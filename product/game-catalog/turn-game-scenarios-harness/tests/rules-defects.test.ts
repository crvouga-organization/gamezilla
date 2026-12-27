import { expect, test } from 'bun:test';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import {
  BOARD_GAME_DEFECTS,
  HIDDEN_GAME_DEFECTS,
  MATCHED_DEFECTS,
  RECORD_DEFECTS,
} from './rules-defects';

knownDefectSuite([
  ...BOARD_GAME_DEFECTS,
  ...HIDDEN_GAME_DEFECTS,
  ...MATCHED_DEFECTS,
  ...RECORD_DEFECTS,
]);

for (const defect of RECORD_DEFECTS) {
  const { faulty, correct, breaks } = defect;
  const matched = correct.id.endsWith('/matched');
  test(`${correct.id} recovers the opening move after a fault and further play`, async () => {
    const move = matched
      ? { action: 'playOn', args: [1, 0] }
      : { action: 'move', args: [0] };
    const fault = {
      action: matched ? 'retryMove' : 'replayTruncated',
      args: [0],
    };
    for (const target of [faulty, correct]) {
      const outcome = await replayScenario(
        target,
        {
          target: target.id,
          fidelity: 'in-process',
          seed: 1,
          network: null,
          decisions: null,
          input: null,
          steps: [move, fault, move],
        },
        null
      );
      expect(outcome.commands.applied).toBe(3);
      expect(outcome.timeline[1]?.sites?.[fault.action]).toContainEqual(
        expect.objectContaining({
          fired: true,
          args: [0],
        })
      );
      expect(outcome.observed).toMatchObject({ moves: 2 });
      if (target === faulty)
        expect(outcome.failure).toMatchObject({
          phase: 'settle',
          invariant: breaks,
        });
      else expect(outcome.failure).toBeNull();
    }
  });
}
