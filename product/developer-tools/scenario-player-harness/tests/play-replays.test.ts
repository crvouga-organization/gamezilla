import { expect, test } from 'bun:test';
import type { ScenarioGroup } from '@product/scenario-catalog-harness/scenario-groups';
import { playReplays } from '../src/play-replays';
import type { RequestedReplay } from '../src/replay-request';
import { withScratchFolder } from '../src/scratch-folder';

const DICE: ScenarioGroup = {
  name: 'dice',
  home: 'product/developer-tools/scenario-player-harness/tests/dice-group',
  targets: 'DICE_TARGETS',
  preloads: [],
};

function rolled(target: string, shown: number): RequestedReplay {
  return {
    key: `${target} ${String(shown)}`,
    fidelity: null,
    replay: {
      target,
      fidelity: 'in-process',
      seed: 3,
      input: shown,
      network: null,
      steps: [],
      decisions: null,
    },
  };
}

test('recordings are played by the group that owns their target', async () => {
  const results = await withScratchFolder((folder) =>
    playReplays(
      [
        rolled('test/dice', 3),
        rolled('test/dice', 7),
        rolled('test/cards', 3),
        { key: 'unreadable', fidelity: null, replay: 7 },
      ],
      folder,
      (target) => (target === 'test/dice' ? DICE : null)
    )
  );
  expect(results.map(({ key, verdict }) => [key, verdict]).toSorted()).toEqual([
    ['test/cards 3', 'incompatible'],
    ['test/dice 3', 'passes'],
    ['test/dice 7', 'fails-as-recorded'],
    ['unreadable', 'incompatible'],
  ]);
}, 60_000);

test('a group whose targets are not exported cannot be played', async () => {
  await expect(
    withScratchFolder((folder) =>
      playReplays([rolled('test/dice', 3)], folder, () => ({
        ...DICE,
        targets: 'CARD_TARGETS',
      }))
    )
  ).rejects.toThrow('exports no scenario targets named CARD_TARGETS');
}, 60_000);
