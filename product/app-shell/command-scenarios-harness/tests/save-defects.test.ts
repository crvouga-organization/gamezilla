import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { COMMAND_INVARIANTS } from '../src/invariants';
import { COURSE_DEFECTS, SAVE_DEFECTS } from './command-defects';
import { RIGHTS_DEFECTS } from './rights-defects';

test('every contract about commands has a controlled defect', () => {
  const planted = [...RIGHTS_DEFECTS, ...SAVE_DEFECTS, ...COURSE_DEFECTS];
  expect(new Set(planted.map(({ breaks }) => breaks))).toEqual(
    new Set(COMMAND_INVARIANTS.map(({ id }) => id))
  );
});

test('losing a committed answer and stopping its retry exposes a missing receipt on replay', async () => {
  const { faulty, correct, breaks } = present(
    SAVE_DEFECTS.find(
      (defect) => defect.breaks === 'commands.trouble-changes-no-outcome'
    ),
    'lost receipt'
  );
  const broken = await replayScenario(
    faulty,
    {
      target: faulty.id,
      fidelity: 'in-process',
      seed: 314,
      input: { leaver: null },
      network: null,
      decisions: null,
      steps: [
        { action: 'nextAnswerIsLost', args: [] },
        { action: 'nextWorkerStops', args: ['retry'] },
        { action: 'leaveSpace', args: ['ben', { spaceId: 'space-of-ada' }] },
      ],
    },
    null
  );
  expect(broken.failure?.invariant).toBe(breaks);
  const repaired = await replayScenario(correct, broken.scenario, null);
  expect(repaired.failure).toBeNull();
  for (const outcome of [broken, repaired]) {
    expect(outcome.commands.skipped).toBe(0);
    expect(outcome.features).toContain('fired:nextAnswerIsLost@before-ack');
    expect(outcome.features).toContain('fired:nextWorkerStops@retry');
  }
});

knownDefectSuite(SAVE_DEFECTS, {
  ...DEFECT_SEARCH,
  scenariosPerBatch: 10,
  minimizingReplays: 10,
});
