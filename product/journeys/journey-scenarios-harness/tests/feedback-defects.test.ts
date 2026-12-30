import { expect, test } from 'bun:test';
import { exploreFaults } from '@platform/deterministic-scenario-shared/fault-exploration';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import { exampleSetup } from '@platform/deterministic-scenario-shared/script-lifecycle';
import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { sendBugReport } from '@product/feedback-harness/delivery';
import { describeBug } from '@product/feedback-harness/draft-edits';
import {
  FEEDBACK_TARGET,
  feedbackTarget,
  openFeedback,
} from '@product/feedback-harness/feedback-target';
import { chooseToReport } from '@product/feedback-harness/opening-gestures';

const missingSecondIssue = feedbackTarget((records) => {
  let submitted = 0;
  return {
    ...records,
    record: async (report) =>
      ++submitted === 2 ? { id: '2' } : records.record(report),
  };
});

knownDefectSuite([
  {
    name: 'acknowledging the second bug report without opening an issue',
    breaks: 'feedback.accepted-reports-arrive',
    faulty: missingSecondIssue,
    correct: FEEDBACK_TARGET,
  },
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

test('two identical offline reports must both arrive after the app restarts', async () => {
  const send = { action: 'sendBugReportSaying', args: ['The board froze'] };
  const scenario = {
    ...exampleSetup('both kept reports'),
    target: FEEDBACK_TARGET.id,
    steps: [
      { action: 'connection', args: [false] },
      send,
      send,
      { action: 'reopenApp', args: [] },
      { action: 'teamStopsReceiving', args: [] },
      { action: 'connection', args: [true] },
    ],
  };
  const failed = await replayScenario(missingSecondIssue, scenario, null);
  expect(failed.failure).toMatchObject({
    phase: 'settle',
    invariant: 'feedback.accepted-reports-arrive',
  });
  const replay = await replayScenario(
    missingSecondIssue,
    failed.scenario,
    null
  );
  expect(replay.failure?.fingerprint).toBe(failed.failure?.fingerprint);
  const fixed = await replayScenario(FEEDBACK_TARGET, failed.scenario, null);
  expect(fixed.failure).toBeNull();
  expect(fixed.checks['feedback.accepted-reports-arrive']).toBe(1);
  expect(fixed.features).toContain('fired:teamStopsReceiving');
});

test('authored form interactions replay with the delivery invariant', async () => {
  await using script = await openFeedback('report from settings');
  await script.apply(chooseToReport);
  await script.apply(describeBug, 'The board froze');
  await script.apply(sendBugReport);
  const result = await script.finish();
  expect(result.failure).toBeNull();
  expect(result.checks['feedback.delivered-once']).toBe(4);
  expect(result.timeline[2]?.sites?.['teamStopsReceiving']).toEqual([
    { args: [], fired: false, placement: 'before' },
  ]);
  const replay = await replayScenario(FEEDBACK_TARGET, result.scenario, null);
  expect(replay.failure).toBeNull();
  expect(replay.checks).toEqual(result.checks);
  expect(replay.commands.applied).toBe(3);
});

test('receiving the right number of reports cannot hide a changed description', async () => {
  const target = feedbackTarget((records) => ({
    ...records,
    record: (report) =>
      records.record({ ...report, description: 'Wrong report' }),
  }));
  const result = await replayScenario(
    target,
    {
      ...exampleSetup('wrong report text'),
      target: target.id,
      steps: [{ action: 'sendBugReportSaying', args: ['The board froze'] }],
    },
    null
  );
  expect(result.failure?.invariant).toBe('feedback.accepted-reports-arrive');
  expect(result.failure?.message).toContain('description mismatch');
  expect(
    (await replayScenario(FEEDBACK_TARGET, result.scenario, null)).failure
  ).toBeNull();
});

test('a single submission can be replayed under every feedback fault', async () => {
  const base = await replayScenario(
    FEEDBACK_TARGET,
    {
      ...exampleSetup('send report'),
      target: FEEDBACK_TARGET.id,
      steps: [{ action: 'sendBugReportSaying', args: ['The board froze'] }],
    },
    null
  );
  expect(base.failure).toBeNull();
  const report = await exploreFaults({
    base,
    target: FEEDBACK_TARGET,
    limits: null,
    expired: () => false,
    maxReplays: 10,
  });
  expect(report.failures).toEqual([]);
  expect(report.complete).toBe(true);
  expect(report.byFault).toMatchObject({
    connection: { candidates: 2, fired: 2 },
    deviceSendsAgain: { candidates: 1, fired: 1 },
    reopenApp: { candidates: 2, fired: 2 },
    teamStopsReceiving: { candidates: 1, fired: 1 },
  });
});

test('feedback faults distinguish a retry, a restart and a refused issue from idle steps', async () => {
  const result = await replayScenario(
    FEEDBACK_TARGET,
    {
      ...exampleSetup('delivery faults'),
      target: FEEDBACK_TARGET.id,
      steps: [
        { action: 'deviceSendsAgain', args: [] },
        { action: 'teamStopsReceiving', args: [] },
        { action: 'connection', args: [false] },
        { action: 'connection', args: [false] },
        { action: 'sendBugReportSaying', args: ['The board froze'] },
        { action: 'reopenApp', args: [] },
        { action: 'connection', args: [true] },
        { action: 'teamReceivesAgain', args: [] },
        { action: 'deviceSendsAgain', args: [] },
        { action: 'connection', args: [false] },
        { action: 'deviceSendsAgain', args: [] },
      ],
    },
    null
  );
  expect(result.failure).toBeNull();
  const sites = result.timeline.map((entry) => entry.sites);
  for (const step of sites)
    expect(Object.keys(step ?? {}).sort()).toEqual([
      'connection',
      'deviceSendsAgain',
      'reopenApp',
      'teamStopsReceiving',
    ]);
  expect(sites[0]?.['deviceSendsAgain']).toEqual([]);
  expect(sites[0]?.['connection']).toContainEqual({
    args: [false],
    placement: 'initial',
  });
  expect(sites[2]?.['connection']).toContainEqual({
    args: [true],
    placement: 'after',
  });
  expect(sites[7]?.['deviceSendsAgain']).toContainEqual({
    args: [],
    placement: 'after',
  });
  expect(sites[10]?.['deviceSendsAgain']).toEqual([]);
  const fired = [];
  for (const [index, step] of sites.entries())
    for (const [name, records] of Object.entries(step ?? {}))
      for (const site of records.filter((record) => record.fired))
        fired.push([index, name, site.args]);
  expect(fired).toEqual([
    [2, 'connection', [false]],
    [5, 'reopenApp', []],
    [6, 'connection', [true]],
    [6, 'teamStopsReceiving', []],
    [8, 'deviceSendsAgain', []],
    [9, 'connection', [false]],
  ]);
});
