import { expect } from 'bun:test';
import {
  gameHistoryStatistics,
  openGameHistory,
} from '@libs/game-session-harness-ts/game-history-actions';
import { Given, Then, When } from '@libs/harness-ts/define';
import {
  givenFinishedSyntheticGame,
  reopenSyntheticApp,
  syntheticAvailable,
  syntheticContinuity,
  syntheticGameShown,
  syntheticUsername,
} from '@libs/synthetic-population-harness-ts/continuity-actions';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { recallContinuity, rememberContinuity } from './continuity-memo';

Given(
  'the Synthetic User {string} has a finished {string} game',
  async (w, name: string, game: string) => {
    await w.s.apply(givenFinishedSyntheticGame, name, game);
  }
);
When(
  'the Synthetic User {string} closes and reopens the app',
  async (w, _name: string) => {
    const before = await rememberContinuity(w);
    await w.s.apply(reopenSyntheticApp, before.board.gameId);
  }
);
Then(
  'the Synthetic User {string} keeps its account and username',
  async (w, _name: string) => {
    const before = recallContinuity(w);
    const after = await w.s.read(syntheticContinuity);
    expect(after.account).toBe(before.account);
    expect(after.account).not.toBeNull();
    expect(await w.s.read(syntheticUsername)).toBe('cedar');
  }
);
Then(
  'the Synthetic User {string} remains available',
  async (w, _name: string) => {
    expect(await w.s.read(syntheticAvailable)).toBe(true);
  }
);
Then(
  'the Synthetic User {string} continues its same multiplayer game',
  async (w, _name: string) => {
    const before = recallContinuity(w);
    const after = await w.s.read(syntheticGameShown, before.board.position);
    expect(after.board.gameId).toBe(before.board.gameId);
    expect(after.board.gameId).not.toBeNull();
    expect(after.board.outcome).toBe('ongoing');
  }
);
Then(
  'the Synthetic User {string} keeps its finished multiplayer result',
  async (w, _name: string) => {
    const before = recallContinuity(w);
    const after = await w.s.read(syntheticGameShown, before.board.position);
    expect(after.board.gameId).toBeNull();
    expect(before.board.announcement).toContain('Victory');
    await w.s.apply(openGameHistory, 'cedar');
    const history = await w.s.read(gameHistoryStatistics, 'cedar');
    expect(history).toMatchObject({ wins: 1, losses: 0, draws: 0 });
    expect(history.record.toLowerCase()).toContain(
      present(before.board.reason, 'before.board.reason')
    );
  }
);
