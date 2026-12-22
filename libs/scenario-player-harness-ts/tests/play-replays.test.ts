import { expect, test } from 'bun:test';
import { playReplays } from '../src/play-replays';
import type { RequestedReplay } from '../src/replay-request';
import { withScratchFolder } from '../src/scratch-folder';

function empty(target: string): RequestedReplay {
  return {
    key: target,
    fidelity: null,
    replay: {
      target,
      fidelity: 'in-process',
      seed: 3,
      input: null,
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
        empty('services/room'),
        empty('services/none'),
        { key: 'unreadable', fidelity: null, replay: 7 },
      ],
      folder
    )
  );
  expect(results.map(({ key, verdict }) => [key, verdict]).toSorted()).toEqual([
    ['services/none', 'incompatible'],
    ['services/room', 'passes'],
    ['unreadable', 'incompatible'],
  ]);
}, 60_000);
