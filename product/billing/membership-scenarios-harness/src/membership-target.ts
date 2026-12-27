import type { Observation } from '@platform/deterministic-scenario-shared/features';
import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import {
  combineFaults,
  directFaults,
} from '@platform/deterministic-scenario-shared/system-definition';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import type {
  FaultSpec,
  ScenarioTarget,
} from '@platform/deterministic-scenario-shared/target';
import { isServerStop } from '@platform/sql-client-harness/server-trouble';
import { defineRuntime } from '@platform/test-runtime-shared/define-runtime';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import { PEOPLE_ACTIONS } from './membership-actions';
import {
  AT_PROVIDER_ACTIONS,
  EVENTS,
  outages,
  TROUBLE,
} from './membership-events';
import { MEMBERSHIP_INVARIANTS } from './membership-invariants';
import { recover } from './membership-recovery';
import type { MembershipParts, MembershipWorld } from './membership-world';
import { startMembership } from './membership-world';

const FAULTS: Readonly<Record<string, FaultSpec>> = {
  noticesHeld: {
    fault: 'latency',
    boundary: 'payment provider to server, over HTTP',
    level: 'ordinary',
    contract: 'A provider can deliver its notices long after the change.',
  },
  noticeRepeats: {
    fault: 'message-duplication',
    boundary: 'payment provider to server, over HTTP',
    level: 'ordinary',
    contract: 'A provider delivers a notice at least once.',
  },
  callTrouble: {
    fault: 'partial-completion',
    boundary: 'server to payment provider, over HTTP',
    level: 'ordinary',
    contract:
      'A call can be refused, never arrive, or take effect while its answer is lost.',
  },
  providerUnreachable: {
    fault: 'failed-request',
    boundary: 'server to payment provider, over HTTP',
    level: 'ordinary',
    contract: 'A provider can refuse every call for a while.',
  },
  serverStops: {
    fault: 'process-restart',
    boundary: 'the server, between any two database statements',
    level: 'harsh',
    contract:
      'A stop rolls back an open transaction. A committed transaction survives even if the worker stops before it answers.',
  },
};

const watchFaults = combineFaults<MembershipWorld>(
  directFaults((world) => ({
    noticesHeld: {
      choices: [[!world.notices.held]],
      evidence: world.notices.held,
    },
    providerUnreachable: {
      choices: outages(world).map((change) => [change]),
      evidence: world.calls.down.size,
    },
  })),
  ({ faults, notices }) => {
    const finish = faults.watch('callTrouble', 'serverStops', 'noticeRepeats');
    return () => {
      const sites = finish();
      const picks = notices.handled.length;
      if (picks === 0) return sites;
      return {
        ...sites,
        noticeRepeats: [
          ...(sites['noticeRepeats'] ?? []),
          { args: [], placement: 'after', picks },
        ],
      };
    };
  }
);

const START_MS = 1_700_000_000_000;

const VIRTUAL_RUNTIME = defineRuntime({
  default: true,
  name: 'virtual',
  create: () => virtualTimeRuntime({ startTime: START_MS }),
});

function observeMembership(world: MembershipWorld): Observation {
  const { calls, nodes, notices, pages, state, stops } = world;
  const { last } = state;
  return {
    memberships: (last?.truth.memberships ?? [])
      .map(({ standing }) => standing)
      .sort()
      .join(' '),
    kept: (last?.kept ?? [])
      .map(({ standing }) => standing)
      .sort()
      .join(' '),
    withAccess: last?.granted.size ?? 0,
    noticesWaiting: notices.waiting.length,
    noticesHeld: notices.held,
    unpaidPages: pages.filter(({ paid }) => !paid).length,
    checkoutAt: nodes.checkout().id,
    unreachable: calls.down.size,
    troubleAhead: calls.isExpected() || stops.isExpected(),
  };
}

const ACTIONS = [
  ...PEOPLE_ACTIONS,
  ...AT_PROVIDER_ACTIONS,
  ...EVENTS,
  ...TROUBLE,
] as const;

const OVERLAPPING: readonly string[] = [
  ...[...PEOPLE_ACTIONS, ...AT_PROVIDER_ACTIONS].map(({ name }) => name),
  'noticeArrives',
  'noticeRepeats',
];

const COUNTED = new Set(['noticeArrives', 'noticeRepeats', 'daysPass']);

function isMembershipStep({ action, args }: ScenarioStep): boolean {
  if (action === 'serverStops') return isServerStop(args);
  if (!COUNTED.has(action)) return true;
  const least =
    action === 'noticeArrives' || action === 'noticeRepeats' ? 0 : 1;
  const [value] = args;
  return typeof value === 'number' && Number.isInteger(value) && value >= least;
}

export function membershipTarget(
  id: string,
  parts: MembershipParts
): ScenarioTarget {
  const happens = (name: string): boolean =>
    parts.actions?.includes(name) ?? true;
  return systemTarget<MembershipWorld>({
    id,
    title: 'Membership: paying for Plus at two payment providers',
    domain: 'persistence',
    sources: [
      'product/billing/billing-server',
      'product/billing/billing-shared',
      'product/permissions/permissions-shared',
      'platform/payments/payments-shared',
      'platform/payments/payments-stripe-server',
      'platform/payments/payments-stripe-shared',
      'platform/outbox/outbox-shared',
    ],
    mechanisms: ['model-based', 'invariant', 'fault-injection', 'concurrency'],
    simulation:
      'The real callback route, billing requests, background work and access rules run against two emulated Stripe accounts. The database runs transactions one after another, so conflicts between two overlapping PostgreSQL transactions are left out, and so are the durable record of a request, the cache of provider answers, Paddle, account deletion and the screens.',
    system: defineSystem<MembershipWorld>({
      name: id,
      runtimes: [VIRTUAL_RUNTIME],
      create: (session) => startMembership(session, parts),
      actions: ACTIONS.filter(({ name }) => happens(name)),
    }),
    accepts: isMembershipStep,
    watchFaults,
    overlapping: OVERLAPPING.filter(happens),
    faults: Object.fromEntries(
      Object.entries(FAULTS).filter(([name]) => happens(name))
    ),
    invariants: MEMBERSHIP_INVARIANTS,
    observe: observeMembership,
    settle: ({ surface }) => recover(surface),
    elapse: { minMs: 1_000, maxMs: 90_000 },
    maxSteps: 24,
  });
}

export const MEMBERSHIP_TARGET = membershipTarget('services/membership', {});
