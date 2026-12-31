import { BrokenContract } from '@platform/deterministic-scenario-shared/broken-contract';
import { exampleSetup } from '@platform/deterministic-scenario-shared/script-lifecycle';
import {
  combineFaults,
  directFaults,
  type SystemInvariant,
} from '@platform/deterministic-scenario-shared/system-definition';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import { defineRuntime } from '@platform/test-runtime-shared/define-runtime';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import { restoreDelivery } from './delivery';
import { createExampleApp } from './example-app';
import { createExamplePerson } from './example-person';
import type { ConfigureRecords } from './example-team';
import { FEEDBACK_ACTIONS } from './feedback';
import type { FeedbackReportingWorld } from './report-world';

const ONCE = 'The team gets each bug report once.';
const ARRIVE =
  'After recovery the team gets every accepted bug report with its original description.';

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
    id: 'feedback.accepted-reports-arrive',
    domain: 'ui',
    guarantee: 'recovery',
    timing: 'settled',
    severity: 'high',
    scope:
      'accepted reports after connectivity, tracker and daily capacity recover',
    contract: ARRIVE,
    basis: 'product/feedback/specs/delivery.feature',
    evidence:
      'submitted descriptions and the reports attached to tracker issues, including repeats',
    needs: [],
    trust: 'proven',
    async check({ surface: { alice, app } }) {
      const expected = alice
        .submitted()
        .map((text) => text.trim())
        .sort();
      const issues = await app.team.received();
      const actual = issues.map(({ report }) => report?.description).sort();
      if (actual.length !== expected.length)
        throw new BrokenContract(
          ARRIVE,
          `expected ${String(expected.length)} submissions, received ${String(actual.length)} issues`
        );
      const mismatch = expected.findIndex((text, i) => actual[i] !== text);
      if (mismatch >= 0)
        throw new BrokenContract(
          ARRIVE,
          `description mismatch at sorted index ${String(mismatch)}`
        );
    },
  },
  {
    id: 'feedback.delivered-once',
    domain: 'ui',
    guarantee: 'safety',
    timing: 'step',
    severity: 'high',
    scope: 'all issues received by the team',
    contract: ONCE,
    basis: 'product/feedback/specs/delivery.feature',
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

const watchFaults = combineFaults<FeedbackReportingWorld>(
  directFaults(({ app }) => {
    const online = app.phone.connection.online();
    return {
      connection: { choices: [[!online]], evidence: online },
      deviceSendsAgain: {
        choices: online && app.team.canRetry(),
        evidence: app.team.retries(),
      },
      reopenApp: { choices: true, evidence: app.surface() },
    };
  }),
  ({ app }) => app.team.watchRefusals()
);

export function feedbackTarget(configure?: ConfigureRecords) {
  const system = defineSystem<FeedbackReportingWorld>({
    name: 'journeys/feedback',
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
    id: 'journeys/feedback',
    domain: 'ui',
    title: 'Feedback delivery through disconnection, retries and restarts',
    system,
    simulation:
      'The reporting UI sends requests to the real handler with in-memory storage and an emulated issue tracker.',
    sources: [
      'product/feedback/feedback-harness',
      'product/feedback/feedback-client',
      'product/feedback/feedback-server',
      'product/feedback/feedback-shared',
    ],
    mechanisms: ['fault-injection', 'invariant'],
    maxSteps: 10,
    faults: FAULTS,
    watchFaults,
    settle: ({ surface }) => restoreDelivery(surface),
    invariants: INVARIANTS,
  });
}

export const FEEDBACK_TARGET = feedbackTarget();

export function openFeedback(testId: string) {
  return FEEDBACK_TARGET.open(exampleSetup(testId));
}
