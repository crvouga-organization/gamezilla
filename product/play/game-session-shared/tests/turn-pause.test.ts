import { expect, test } from 'bun:test';
import { present } from '@pkgs/assert-root-shared-ts/present';
import type { RoomState } from '@pkgs/room-root-shared-ts/types';
import { createTurnGames } from '@pkgs/turn-game-shared-ts/game-rules';
import { playGameSessionMove } from '../src/game-session-play';
import {
  type GameSession,
  GameSessionsAttr,
  gameSessionRemaining,
  newGameSession,
} from '../src/game-session-state';
import { GameSessionTimesAttr, trackTurn } from '../src/game-session-times';
import { tokenPassRules } from './token-pass';

const games = createTurnGames([
  { rules: tokenPassRules, capabilities: { 'vs-human': {} } },
]);

test('two pauses after an untimed commitment preserve every active part of the public turn', () => {
  const committed: GameSession = {
    ...newGameSession({
      id: 'pass',
      creator: 'alice',
      position: tokenPassRules.initial(),
      sides: ['white', 'black', 'red', 'blue'],
    }),
    status: 'active',
    minutes: 1,
    increment: 2,
    startedAt: 100,
    turnStartedAt: 100,
    remaining: { white: 60_000, black: 60_000, red: 60_000, blue: 60_000 },
    committed: ['white', 'black', 'red', 'blue'],
  };
  let state: RoomState = GameSessionsAttr({ current: committed, history: [] });
  function update(current: GameSession) {
    state = {
      ...state,
      ...trackTurn(state, current),
      ...GameSessionsAttr({ current, history: [] }),
    };
    return current;
  }
  function pause(game: GameSession, stop: number, resume: number) {
    const paused = update({
      ...game,
      remaining: gameSessionRemaining(game, stop),
      turnStartedAt: null,
    });
    return update({ ...paused, turnStartedAt: resume });
  }
  const resolved = update(
    present(playGameSessionMove(committed, 'passed:red', 5100, games), 'pass')
  );
  expect(
    GameSessionTimesAttr.from(state)[committed.id]?.[0] ?? null
  ).toBeNull();
  const first = pause(resolved, 8100, 20_000);
  expect(first.remaining.red).toBe(57_000);
  const second = pause(first, 20_250, 65_000);
  expect(second.remaining.red).toBe(56_750);
  update(present(playGameSessionMove(second, 'play:2', 65_250, games), 'play'));
  expect(GameSessionTimesAttr.from(state)[committed.id]).toEqual([
    null,
    { side: 'red', spentMs: 3500, remainingMs: 58_500 },
  ]);
});
