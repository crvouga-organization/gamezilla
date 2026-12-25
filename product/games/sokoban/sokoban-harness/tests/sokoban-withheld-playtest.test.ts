import { expect, test } from 'bun:test';
import { ownSokobanDraft } from '@libs/sokoban-harness-ts/sokoban-building';
import { playtestSokobanDraft } from '@libs/sokoban-harness-ts/sokoban-proof';
import { screensOf } from '@libs/sokoban-harness-ts/sokoban-screen';
import { SOKOBAN_TARGET } from '@libs/sokoban-harness-ts/sokoban-system';
import { exampleSetup } from '@pkgs/deterministic-scenario-shared-ts/script-lifecycle';

// regression: sokoban-playtest-withheld-harness-waits
test('a playtest the builder withholds is refused, not awaited', async () => {
  await using run = await SOKOBAN_TARGET.open(exampleSetup('cb88294e5aedae41'));
  await run.apply(ownSokobanDraft, 'Corner', [
    ['', 'A', 'B', 'C'],
    ['1', 'floor', 'crate', 'goal'],
  ]);
  await run.apply(playtestSokobanDraft);
  expect(await run.read((s) => screensOf(s, 'alice:phone').play)).toBeNull();
});
