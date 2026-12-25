import { expect, test } from 'bun:test';
import { observeAttemptAdoption } from '@libs/game-puzzle-harness-ts/attempt-adoption-actions';
import { arrangePersonalAttempt } from '@libs/game-puzzle-harness-ts/attempt-fixtures';
import { CONTENT_TARGET } from '@libs/game-puzzle-harness-ts/content-system';
import { exampleSetup } from '@pkgs/deterministic-scenario-shared-ts/script-lifecycle';

// regression: puzzle-position-saved-before-head-adopted
test('a move played before its saved head is displayed continues from that head', async () => {
  await using run = await CONTENT_TARGET.open(exampleSetup('f1dd5ec2c3fbf35d'));
  await run.apply(arrangePersonalAttempt, { title: 'River', fresh: true });
  await run.apply(observeAttemptAdoption, 'bob:phone');
  expect(
    await run.read((s) => s.notices.get('attempt-plays-ahead-of-head'))
  ).toBe('true');
  expect(
    await run.read((s) => s.notices.get('attempt-continued-from-saved-head'))
  ).toBe('true');
});
