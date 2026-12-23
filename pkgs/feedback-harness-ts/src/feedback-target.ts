import { BrokenContract } from '@pkgs/deterministic-scenario-shared-ts/broken-contract';
import { exampleSetup } from '@pkgs/deterministic-scenario-shared-ts/script-lifecycle';
import type { SystemInvariant } from '@pkgs/deterministic-scenario-shared-ts/system-definition';
import { systemTarget } from '@pkgs/deterministic-scenario-shared-ts/system-target';
import { defineRuntime } from '@pkgs/harness-root-shared-ts/define-runtime';
import { defineSystem } from '@pkgs/harness-root-shared-ts/define-system';
import { virtualTimeRuntime } from '@pkgs/harness-root-shared-ts/virtual-time-runtime';
import { createExampleApp } from './example-app';
import { createExamplePerson } from './example-person';
import type { ConfigureRecords } from './example-team';
import { FEEDBACK_ACTIONS, type FeedbackReportingWorld } from './feedback';

const ONCE = 'The team gets each bug report once.';

const FAULTS = {
  connection: {
    fault: 'disconnect',
    level: 'ordinary',
    boundary: 'reporting device',
    contract: 'A device can lose and regain connectivity.',
  },
  deviceSendsAgain: {
    fault: 'message-duplication',
    level: 'ordinary',
    boundary: 'report submission',
    contract: 'A device may retry a submission after delivery.',
  },
  teamStopsReceiving: {
    fault: 'failed-request',
    level: 'ordinary',
    boundary: 'issue tracker',
    contract: 'The tracker may temporarily refuse reports.',
  },
  reopenApp: {
    fault: 'process-restart',
    level: 'ordinary',
    boundary: 'reporting device',
    contract: 'The app can restart with pending reports.',
  },
} as const;

const INVARIANTS: readonly SystemInvariant<FeedbackReportingWorld>[] = [
  {
    id: 'feedback.delivered-once',
    domain: 'ui',
    guarantee: 'safety',
    timing: 'step',
    severity: 'high',
    scope: 'all issues received by the team',
    contract: ONCE,
    basis: 'specs/feedback/delivery.feature',
    evidence: 'the repeated report ID',
    needs: [],
    trust: 'proven',
    async check({ surface }) {
      const seen = new Set<string>();
      for (const { report } of await surface.app.team.received()) {
        if (report === null)
          throw new Error('Missing report for a received issue');
        if (seen.has(report.id)) throw new BrokenContract(ONCE, report.id);
        seen.add(report.id);
      }
    },
  },
];

export function feedbackTarget(configure?: ConfigureRecords) {
  const system = defineSystem<FeedbackReportingWorld>({
    name: 'services/feedback',
    async create(session) {
      const app = createExampleApp(session, configure);
      await app.boot();
      session.onDispose(() => app.close());
      return { session, app, alice: createExamplePerson(session, app) };
    },
    runtimes: [
      defineRuntime({
        name: 'virtual',
        default: true,
        create: () => virtualTimeRuntime(),
      }),
    ],
    actions: FEEDBACK_ACTIONS,
  });
  return systemTarget({
    id: 'services/feedback',
    domain: 'ui',
    title: 'Feedback delivery through disconnection, retries and restarts',
    system,
    simulation:
      'The reporting UI sends requests to the real handler with in-memory storage and an emulated issue tracker.',
    sources: [
      'pkgs/feedback-harness-ts',
      'pkgs/feedback-client-ts',
      'pkgs/feedback-server-ts',
      'pkgs/feedback-shared-ts',
    ],
    mechanisms: ['fault-injection', 'invariant'],
    maxSteps: 10,
    faults: FAULTS,
    invariants: INVARIANTS,
  });
}

export const FEEDBACK_TARGET = feedbackTarget();

export function openFeedback(testId: string) {
  return FEEDBACK_TARGET.open(exampleSetup(testId));
}
