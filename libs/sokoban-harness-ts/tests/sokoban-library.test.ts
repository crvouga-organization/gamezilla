import { expect, test } from 'bun:test';
import {
  playingStarter,
  startStarterPuzzle,
} from '@libs/sokoban-harness-ts/sokoban-starter';
import { sokobanSystem } from '@libs/sokoban-harness-ts/sokoban-system';

test('the puzzle library can open an ordinary pack without a live room', async () => {
  await using run = await sokobanSystem.run({ seed: '3c07fd9849a2e511' });
  await run.apply(startStarterPuzzle, 'alice:phone', 0);
  expect(await run.read((s) => playingStarter(s, 'alice:phone'))).toBe(0);
});
