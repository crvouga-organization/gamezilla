import { expect, test } from 'bun:test';
import {
  playingStarter,
  startStarterPuzzle,
} from '@product/sokoban-harness/sokoban-starter';
import { SOKOBAN_TARGET } from '@product/sokoban-harness/sokoban-system';
import { exampleSetup } from '@platform/deterministic-scenario-shared/script-lifecycle';

test('the puzzle library can open an ordinary pack without a live room', async () => {
  await using run = await SOKOBAN_TARGET.open(exampleSetup('3c07fd9849a2e511'));
  await run.apply(startStarterPuzzle, 'alice:phone', 0);
  expect(await run.read((s) => playingStarter(s, 'alice:phone'))).toBe(0);
});
