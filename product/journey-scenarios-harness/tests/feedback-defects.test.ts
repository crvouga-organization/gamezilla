import { expect, test } from 'bun:test';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import {
  chooseToReport,
  describeBug,
  sendBugReport,
} from '@platform/feedback-harness/feedback';
import {
  FEEDBACK_TARGET,
  feedbackTarget,
  openFeedback,
} from '@platform/feedback-harness/feedback-target';

knownDefectSuite([
  {
    name: 'forgetting received reports when a submission is retried',
    breaks: 'feedback.delivered-once',
    faulty: feedbackTarget((records) => ({
      ...records,
      find: async () => null,
    })),
    correct: FEEDBACK_TARGET,
  },
]);

test('authored form interactions replay with the delivery invariant', async () => {
  await using script = await openFeedback('report from settings');
  await script.apply(chooseToReport);
  await script.apply(describeBug, 'The board froze');
  await script.apply(sendBugReport);
  const result = await script.finish();
  expect(result.failure).toBeNull();
  expect(result.checks['feedback.delivered-once']).toBe(4);
  const replay = await replayScenario(FEEDBACK_TARGET, result.scenario, null);
  expect(replay.failure).toBeNull();
  expect(replay.checks).toEqual(result.checks);
  expect(replay.commands.applied).toBe(3);
});
