import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { BOARD_DEFECTS } from './board-defects';
import { TABLE_DEFECTS } from './table-defects';

knownDefectSuite(TABLE_DEFECTS);
knownDefectSuite(BOARD_DEFECTS, {
  ...DEFECT_SEARCH,
  batches: 2,
  scenariosPerBatch: 8,
  minimizingReplays: 10,
});

test('a correct second prediction cannot hide a wrong first prediction in the same batch', async () => {
  const { faulty, correct, breaks } = present(
    TABLE_DEFECTS.find(
      ({ name }) => name === 'a game that shows another move on the device'
    ),
    'a device that always predicts column 3'
  );
  for (const target of [correct, faulty]) {
    const outcome = await replayScenario(
      target,
      {
        target: target.id,
        fidelity: 'in-process',
        seed: 1,
        network: null,
        decisions: null,
        input: null,
        steps: [{ action: 'hurry', args: [2, 8] }],
      },
      null
    );
    if (target === correct) expect(outcome.failure).toBeNull();
    else expect(outcome.failure?.invariant).toBe(breaks);
  }
});
