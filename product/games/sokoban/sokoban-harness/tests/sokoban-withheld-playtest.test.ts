import { expect, test } from 'bun:test';
import { exampleSetup } from '@platform/deterministic-scenario-shared/script-lifecycle';
import { ownSokobanDraft } from '@product/sokoban-harness/sokoban-building';
import { playtestSokobanDraft } from '@product/sokoban-harness/sokoban-proof';
import { screensOf } from '@product/sokoban-harness/sokoban-screen';
import { SOKOBAN_TARGET } from '@product/sokoban-harness/sokoban-system';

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
