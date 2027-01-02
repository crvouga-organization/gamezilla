import { expect, test } from 'bun:test';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import { GAME_TARGETS } from '../src/targets';

test('word-tiles-3 rematch after a server restart keeps every device on the new deal', async () => {
  const target = GAME_TARGETS.find(
    (candidate) => candidate.id === 'games/word-tiles-3/table'
  );
  if (!target) throw new Error('missing games/word-tiles-3/table target');
  const result = await replayScenario(
    target,
    {
      target: target.id,
      fidelity: 'in-process',
      seed: 2147483621,
      input: {
        ahead: 0,
        deal: 0,
        line: 'open',
        options: [],
        rotate: 0,
      },
      network: null,
      steps: [
        { action: 'agreeDraw', args: [] },
        { action: 'restart', args: [0] },
        { action: 'rematch', args: [0] },
      ],
      decisions: {
        schedule: { rest: 'first', picks: [] },
        network: { rest: 'reliable', picks: [] },
      },
    },
    null
  );
  expect(result.failure).toBeNull();
  expect(result.commands.applied).toBe(3);
});
