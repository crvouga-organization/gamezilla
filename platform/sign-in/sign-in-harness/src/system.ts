import type { Observation } from '@platform/deterministic-scenario-shared/features';
import type {
  ScenarioSetup,
  ScenarioStep,
} from '@platform/deterministic-scenario-shared/scenario';
import { exampleSetup } from '@platform/deterministic-scenario-shared/script-lifecycle';
import {
  combineFaults,
  directFaults,
  type SystemDefinition,
} from '@platform/deterministic-scenario-shared/system-definition';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import type { FaultSpec } from '@platform/deterministic-scenario-shared/target';
import { isServerStop } from '@platform/sql-client-harness/server-trouble';
import { defineRuntime } from '@platform/test-runtime-shared/define-runtime';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import { gen } from '@platform/test-runtime-shared/fast-check';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import fc from 'fast-check';
import { OVERLAPPING_SIGN_IN, SIGN_IN_ACTIONS } from './sign-in-actions';
import { CLOCK_OFFSETS } from './sign-in-events';
import { SIGN_IN_INVARIANTS } from './sign-in-invariants';
import { appleIsUsed, hasStarted } from './sign-in-moments';
import { recover } from './sign-in-recovery';
import type { SignInArgs, SignInParts, SignInWorld } from './sign-in-world';
import { lookAround, startSignIn } from './sign-in-world';

const FAULTS: Readonly<Record<string, FaultSpec>> = {
  setProviderFault: {
    fault: 'failed-request',
    boundary: 'server to Google or Apple, over HTTP',
    level: 'ordinary',
    contract:
      'A provider can refuse, fail or answer with a stale or unknown key at any time.',
  },
  setOnline: {
    fault: 'disconnect',
    boundary: 'device link',
    level: 'ordinary',
    contract: 'A device can lose its connection and get it back at any time.',
  },
  requestTrouble: {
    fault: 'partial-completion',
    boundary: 'device to server or provider, over HTTP',
    level: 'ordinary',
    contract:
      'A request can fail before it reaches the server, or after it took effect and before the answer arrives.',
  },
  appRestarts: {
    fault: 'process-restart',
    boundary: 'the app on a device',
    level: 'ordinary',
    contract:
      'The system can close the app at any time; what it stored stays, what it held in memory is gone.',
  },
  wrongClock: {
    fault: 'clock-skew',
    boundary: 'the clock of a device',
    level: 'ordinary',
    contract: 'A device can show any time; nothing keeps it near the server.',
  },
  appleHoldsNotices: {
    fault: 'latency',
    boundary: 'Apple to server, over HTTP',
    level: 'ordinary',
    contract: 'Apple can deliver a notice long after what it tells about.',
  },
  appleDeliversLate: {
    fault: 'message-reordering',
    boundary: 'Apple to server, over HTTP',
    level: 'ordinary',
    contract:
      'Each notice is a request of its own, so one that fails or is slow can arrive after a newer one.',
  },
  appleRepeats: {
    fault: 'message-duplication',
    boundary: 'Apple to server, over HTTP',
    level: 'ordinary',
    contract: 'Apple sends a notice again when it did not hear the answer.',
  },
  mailWorks: {
    fault: 'failed-request',
    boundary: 'server to the mail service',
    level: 'ordinary',
    contract: 'Sending mail can stop working and start again.',
  },
  serverStops: {
    fault: 'process-restart',
    boundary: 'the server, between any two database statements',
    level: 'harsh',
    contract:
      'A stop rolls back an open transaction. A committed transaction survives even if the worker stops before it answers.',
  },
};

const watchFaults = combineFaults<SignInWorld>(
  directFaults((world) => {
    const { clients, devices, notices, store, trouble } = world;
    const actors = [...clients.values()];
    const started = hasStarted(world);
    const clocks = [...devices].map(([device, { clock }]) => ({
      device,
      aheadMs: clock.aheadMs,
    }));
    return {
      setOnline: {
        choices: actors.map(({ id, online }) => [
          { clientId: id, online: !online },
        ]),
        evidence: actors.filter(({ online }) => online).length,
      },
      appRestarts: {
        choices: started ? actors.map(({ id }) => [id]) : [],
        evidence: trouble.restarts,
      },
      wrongClock: {
        choices: started
          ? clocks.flatMap(({ device, aheadMs: current }) =>
              CLOCK_OFFSETS.filter((offset) => offset !== current).map(
                (aheadMs) => [{ device, aheadMs }]
              )
            )
          : [],
        evidence: clocks.map(({ aheadMs }) => aheadMs).join(','),
      },
      appleHoldsNotices: {
        choices: appleIsUsed(world) ? [[!notices.holds()]] : [],
        evidence: notices.holds(),
      },
      appleDeliversLate: {
        choices: notices.waiting.length,
        evidence: notices.deliveries(),
      },
      appleRepeats: {
        choices: notices.sent.length,
        evidence: notices.deliveries(),
      },
      mailWorks: {
        choices: [[!store.mail.available]],
        evidence: store.mail.available,
      },
    };
  }),
  ({ faults }) =>
    faults.watch('requestTrouble', 'serverStops', 'setProviderFault')
);

const START_MS = 1_700_000_000_000;

const VIRTUAL_RUNTIME = defineRuntime({
  default: true,
  name: 'virtual',
  create: () => virtualTimeRuntime({ startTime: START_MS }),
});

const CASTS = [
  ['uma@unverified.test'],
  ['chris@gmail.com'],
  ['chris@gmail.com', 'uma@unverified.test'],
  ['alice@gmail.com', 'alice@icloud.com', 'uma@unverified.test'],
  ['chris@gmail.com', 'dan@icloud.com', 'wendy@workspace.test'],
] as const;

async function observeSignIn(world: SignInWorld): Promise<Observation> {
  if (world.trouble.last !== null) await lookAround(world);
  const { clients, devices, model, notices, server, store, trouble } = world;
  const actors = [...clients.values()];
  const { last } = trouble;
  const held = actors.flatMap(({ bearer }) =>
    bearer === null ? [] : [bearer]
  );
  return {
    openSignIns: last?.open.size ?? 0,
    accounts: last?.accounts.size ?? 0,
    methods: last?.methods.size ?? 0,
    asked: actors.filter(({ pendingLink }) => pendingLink !== null).length,
    offline: actors.filter(({ online }) => !online).length,
    stolen: new Set(held).size < held.length,
    unsentSignOuts: last?.retiring.size ?? 0,
    unusedLinks: [...model.emailLinks.values()].filter(({ spent }) => !spent)
      .length,
    noticesWaiting: notices.waiting.length,
    troubleAhead:
      server.isExpected() ||
      [...devices.values()].some(({ link }) => link.isExpected()),
    mailWorks: store.mail.available,
  };
}

function isWholeFrom(least: number): (value: unknown) => boolean {
  return (value) =>
    typeof value === 'number' && Number.isInteger(value) && value >= least;
}

const RANGES: Readonly<Record<string, (value: unknown) => boolean>> = {
  timePasses: isWholeFrom(1),
  answersLater: isWholeFrom(1),
  appleDeliversLate: isWholeFrom(0),
  appleRepeats: isWholeFrom(0),
  requestTrouble: (value) =>
    typeof value === 'object' &&
    value !== null &&
    'at' in value &&
    isWholeFrom(1)(value.at),
};

function isSignInStep({ action, args }: ScenarioStep): boolean {
  if (action === 'serverStops') return isServerStop(args);
  return RANGES[action]?.(args[0]) ?? true;
}

export function signInDefinition(
  id: string,
  parts: SignInParts
): SystemDefinition<SignInWorld> {
  const happens = (name: string): boolean =>
    parts.actions?.includes(name) ?? true;
  const system = defineSystem<SignInWorld, SignInArgs>({
    name: id,
    args: { fabric: 'emulates-sqlite', devices: 2, cast: CASTS[2] },
    sample: () =>
      gen(
        fc.record({
          fabric: fc.constantFrom(
            'emulates-sqlite',
            'emulates-sqlite',
            'emulates-sqlite',
            'emulates-postgres'
          ),
          devices: fc.integer({ min: 2, max: 3 }),
          cast: fc.constantFrom(...CASTS),
        })
      ),
    runtimes: [VIRTUAL_RUNTIME],
    create: (session, args) => startSignIn(session, args, parts),
    actions: SIGN_IN_ACTIONS.filter(({ name }) => happens(name)),
  });
  return {
    id,
    title: 'Sign-in: accounts, sign-in methods and sign-ins on several devices',
    domain: 'auth',
    sources: [
      'platform/sign-in/sign-in-inhouse-harness',
      'platform/sign-in/sign-in-inhouse-server',
      'platform/sign-in/sign-in-inhouse-client',
      'platform/sign-in/sign-in-inhouse-shared',
      'platform/sign-in/sign-in-shared',
      'platform/sign-in/sign-in-harness',
    ],
    mechanisms: ['model-based', 'invariant', 'fault-injection', 'concurrency'],
    simulation:
      'The real server routes and the real client run against emulated Google, Apple and mail. The database runs transactions one after another, so conflicts between two overlapping PostgreSQL transactions are left out, and so are browsers and the link from a sign-in to a player account.',
    system,
    accepts: isSignInStep,
    watchFaults,
    overlapping: OVERLAPPING_SIGN_IN.filter(happens),
    faults: Object.fromEntries(
      Object.entries(FAULTS).filter(([name]) => happens(name))
    ),
    invariants: SIGN_IN_INVARIANTS,
    observe: observeSignIn,
    settle: ({ surface }) => recover(surface),
    elapse: { minMs: 1_000, maxMs: 6 * 60_000 },
    maxSteps: 30,
  };
}

export const SIGN_IN = signInDefinition('services/sign-in', {});
export const SIGN_IN_TARGET = systemTarget(SIGN_IN);

export function signInSetup(testId: string, devices: number): ScenarioSetup {
  return exampleSetup(testId, {
    fabric: 'emulates-sqlite',
    devices,
    cast: [...CASTS[2]],
  });
}
