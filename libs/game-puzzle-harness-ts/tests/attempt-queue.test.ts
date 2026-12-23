import { expect, test } from 'bun:test';
import { arrangePersonalAttempt } from '@libs/game-puzzle-harness-ts/attempt-fixtures';
import { playTwoMovesAtOnce } from '@libs/game-puzzle-harness-ts/attempt-queue-actions';
import { CONTENT_TARGET } from '@libs/game-puzzle-harness-ts/content-system';
import { exampleSetup } from '@pkgs/deterministic-scenario-shared-ts/script-lifecycle';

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
