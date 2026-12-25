import { expect, test } from 'bun:test';
import { exampleSetup } from '@platform/deterministic-scenario-shared/script-lifecycle';
import { observeAttemptAdoption } from '@product/game-puzzle-harness/attempt-adoption-actions';
import { arrangePersonalAttempt } from '@product/game-puzzle-harness/attempt-fixtures';
import { CONTENT_TARGET } from '@product/game-puzzle-harness/content-system';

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
