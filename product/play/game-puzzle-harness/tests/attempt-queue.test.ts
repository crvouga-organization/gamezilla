import { expect, test } from 'bun:test';
import { exampleSetup } from '@platform/deterministic-scenario-shared/script-lifecycle';
import { arrangePersonalAttempt } from '@product/game-puzzle-harness/attempt-fixtures';
import { playTwoMovesAtOnce } from '@product/game-puzzle-harness/attempt-queue-actions';
import { CONTENT_TARGET } from '@product/game-puzzle-harness/content-system';

// regression: puzzle-moves-dropped-while-saving
test('a move played while the one before it is still saving is kept', async () => {
  await using run = await CONTENT_TARGET.open(exampleSetup('attempt-queue'));
  await run.apply(arrangePersonalAttempt, { title: 'River', fresh: true });
  await run.apply(playTwoMovesAtOnce, 'bob:phone');
  expect(await run.read((s) => s.notices.get('second-move-playable'))).toBe(
    'true'
  );
  expect(await run.read((s) => s.notices.get('moves-saved-in-order'))).toBe(
    'true'
  );
});
