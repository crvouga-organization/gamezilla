import { expect, test } from 'bun:test';
import {
  inTournament,
  tournamentAward,
} from '@libs/game-session-client-ts/tournament-award';
import { gameSessionInitialAttrs } from '@libs/game-session-shared-ts/game-session-router';
import {
  type GameSession,
  GameSessionsAttr,
  newGameSession,
} from '@libs/game-session-shared-ts/game-session-state';
import {
  type Tournament,
  TournamentsAttr,
} from '@libs/game-session-shared-ts/space-tournament';

const cup: Tournament = {
  id: 'cup',
  game: 'race',
  players: ['alice', 'bob'],
  seats: 2,
  first: 0,
  limit: null,
  createdAt: 0,
  format: 'arena',
  durationMinutes: 5,
  endsAt: 300_000,
};

function played(changes: Partial<GameSession> = {}): GameSession {
  return {
    ...newGameSession({ id: 'one', creator: 'alice', position: cup.game }),
    black: { kind: 'person', person: 'bob' },
    status: 'completed',
    tournamentId: cup.id,
    tournamentPairing: cup.id,
    startedAt: 1,
    endedAt: 2,
    outcome: 'white wins on time',
    ...changes,
  };
}

function awarded(
  person: string,
  current: GameSession,
  history: readonly GameSession[] = []
) {
  const state = {
    ...gameSessionInitialAttrs(),
    ...TournamentsAttr([cup]),
    ...GameSessionsAttr({ current, history: [...history] }),
  };
  return tournamentAward(state, current, person, (fen) => fen);
}

// regression: tournament-result-hides-points
test('a tournament game says what it earned and where that leaves the player', () => {
  const game = played();
  expect(awarded('alice', game)).toEqual({ points: 3, total: 3, rank: 1 });
  expect(awarded('bob', game)).toEqual({ points: 0, total: 0, rank: 2 });
});

test('a second game adds to the total', () => {
  const second = played({
    id: 'two',
    creator: 'bob',
    white: { kind: 'person', person: 'bob' },
    black: { kind: 'person', person: 'alice' },
  });
  expect(awarded('alice', second, [played()])).toEqual({
    points: 0,
    total: 3,
    rank: 1,
  });
});

test('a game that does not count awards nothing but keeps the standing', () => {
  const cancelled = played({ status: 'cancelled', outcome: '' });
  expect(inTournament(cancelled)).toBe(true);
  expect(awarded('alice', cancelled)).toMatchObject({ points: null, total: 0 });
});

test('no award outside a tournament, before the end, or for someone not in it', () => {
  const plain = played({
    tournamentId: undefined,
    tournamentPairing: undefined,
  });
  expect(inTournament(plain)).toBe(false);
  expect(awarded('alice', plain)).toBeNull();
  expect(awarded('alice', played({ status: 'active', endedAt: null }))).toBe(
    null
  );
  expect(awarded('watcher', played())).toBeNull();
});
