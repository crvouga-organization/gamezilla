import { expect } from 'bun:test';
import { Then, When } from '@product/test-world-harness/define';
import { continueSyntheticActivity } from '@product/synthetic-population-harness/ongoing-activity-actions';
import { syntheticBoardOf } from '@product/synthetic-population-harness/synthetic-user-reads';
import { recallContinuity, rememberContinuity } from './continuity-memo';

When('"Cedar" continues its current activity', async (w) => {
  await rememberContinuity(w);
  await w.s.apply(continueSyntheticActivity);
});
Then('{string} has a multiplayer result', async (w, name: string) => {
  const before = recallContinuity(w);
  const after = await w.s.read(syntheticBoardOf, name);
  expect(after.gameId).toBe(before.board.gameId);
  expect(['white', 'black', 'draw']).toContain(after.outcome ?? '');
  expect(after.announcement).toBeTruthy();
});
