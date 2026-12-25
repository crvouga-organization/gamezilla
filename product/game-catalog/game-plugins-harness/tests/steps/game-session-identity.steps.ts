import { expect } from 'bun:test';
import { readGameSessionName } from '@product/game-session-harness/game-session-names';
import type { GameSessionSide } from '@product/game-session-shared/game-session-state';
import { Then } from '@product/test-world-harness/define';
import { backToGameSessions, hostOf } from './game-world';

Then(
  'the {gameSide} is named {username}',
  async (w, side: GameSessionSide, username: string) => {
    await backToGameSessions(w, hostOf(w));
    expect(await w.s.read(readGameSessionName, hostOf(w), side)).toBe(username);
  }
);
