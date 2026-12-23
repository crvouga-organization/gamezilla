import { expect, test } from 'bun:test';
import { tournamentResults } from '../src/competition-results';
import { type GameSession, newGameSession } from '../src/game-session-state';
import type { Tournament } from '../src/space-tournament';

const arena: Tournament = {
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

function game(id: string, white = 'alice', black = 'bob'): GameSession {
  return {
    ...newGameSession({ id, creator: white, position: arena.game }),
    black: { kind: 'person', person: black },
    status: 'completed',
    tournamentId: arena.id,
    tournamentPairing: arena.id,
    startedAt: 299_999,
    endedAt: 300_001,
    outcome: 'white wins on time',
  };
}

test('Arena advances once per valid game and keeps the live pairing in its assigned order', () => {
  const first = game('first');
  const second = game('second', 'bob', 'alice');
  const history = [
    game('swapped', 'bob', 'alice'),
    { ...first, startedAt: 300_000 },
    first,
    { ...second, id: first.id },
    { ...second, tournamentPairing: 'other' },
  ];
  const current = { ...second, status: 'active' as const, endedAt: null };
  const pending = tournamentResults(arena, { history, current }, (fen) => fen);
  expect(pending.fixtures).toEqual([
    { people: ['alice', 'bob'], game: first },
    { people: ['bob', 'alice'], game: null },
  ]);
  expect(pending.players.map((player) => player.points)).toEqual([3, 0]);
  const final = tournamentResults(
    { ...arena, limit: history.length + 1 },
    { history, current: second },
    (fen) => fen
  );
  expect(final.fixtures.map((fixture) => fixture.game)).toEqual([
    first,
    second,
  ]);
  expect(final.players.map((player) => player.points)).toEqual([3, 3]);
});
