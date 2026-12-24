import { expect } from 'bun:test';
import {
  gameHistoryStatistics,
  openGameHistory,
} from '@product/game-session-harness/game-history-actions';
import { Given, Then, When } from '@product/test-world-harness/define';
import {
  givenFinishedSyntheticGame,
  reopenSyntheticApp,
  syntheticAvailable,
  syntheticContinuity,
  syntheticGameShown,
  syntheticUsername,
} from '@product/synthetic-population-harness/continuity-actions';
import { present } from '@platform/assert-shared/present';
import { recallContinuity, rememberContinuity } from './continuity-memo';

Given(
  'the Synthetic User {string} has a finished {string} game',
  async (w, name: string, game: string) => {
    await w.s.apply(givenFinishedSyntheticGame, name, game);
  }
);
When('the Synthetic User "Cedar" closes and reopens the app', async (w) => {
  const before = await rememberContinuity(w);
  await w.s.apply(reopenSyntheticApp, before.board.gameId);
});
Then('the Synthetic User "Cedar" keeps its account and username', async (w) => {
  const before = recallContinuity(w);
  const after = await w.s.read(syntheticContinuity);
  expect(after.account).toBe(before.account);
  expect(after.account).not.toBeNull();
  expect(await w.s.read(syntheticUsername)).toBe('cedar');
});
Then('the Synthetic User "Cedar" remains available', async (w) => {
  expect(await w.s.read(syntheticAvailable)).toBe(true);
});
Then(
  'the Synthetic User "Cedar" continues its same multiplayer game',
  async (w) => {
    const before = recallContinuity(w);
    const after = await w.s.read(syntheticGameShown, before.board.position);
    expect(after.board.gameId).toBe(before.board.gameId);
    expect(after.board.gameId).not.toBeNull();
    expect(after.board.outcome).toBe('ongoing');
  }
);
Then(
  'the Synthetic User "Cedar" keeps its finished multiplayer result',
  async (w) => {
    const before = recallContinuity(w);
    const after = await w.s.read(syntheticGameShown, before.board.position);
    expect(after.board.gameId).toBeNull();
    expect(before.board.announcement).toContain('You won');
    await w.s.apply(openGameHistory, 'cedar');
    const history = await w.s.read(gameHistoryStatistics, 'cedar');
    expect(history).toMatchObject({ wins: 1, losses: 0, draws: 0 });
    expect(history.record.toLowerCase()).toContain(
      present(before.board.reason, 'before.board.reason')
    );
  }
);
