import { expect, test } from 'bun:test';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { gameSessionInitialAttrs } from '../src/game-session-router';
import {
  ChangeTournament,
  reduceTournament,
  TournamentChanged,
  type TournamentRequest,
  TournamentsAttr,
  tournamentRevision,
} from '../src/space-tournament';
import { fourSeatRoom, PEOPLE } from './four-seat-room';

const create = { operation: 'create', game: 'four-seat-race' } as const;

function tournamentRoom() {
  const room = fourSeatRoom();
  let replay = gameSessionInitialAttrs();
  function change(actor: string, request: TournamentRequest, at: number) {
    const result = room.deliver(actor, ChangeTournament(request), at);
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    const entry = present(
      result.events.find(TournamentChanged.is),
      'change'
    ).payload;
    replay = reduceTournament(replay, entry);
    return entry;
  }
  return { room, change, tournaments: () => TournamentsAttr.from(replay) };
}

test('creation accepts only whole minutes from one minute to one week and no client timestamp', () => {
  for (const delayMinutes of [1, 10_080])
    expect(ChangeTournament.validatePayload({ ...create, delayMinutes })).toBe(
      true
    );
  for (const delayMinutes of [-1, 0, 1.5, 10_081, '1', null])
    expect(ChangeTournament.validatePayload({ ...create, delayMinutes })).toBe(
      false
    );
  expect(ChangeTournament.validatePayload({ ...create, startsAt: 42 })).toBe(
    false
  );
});

test('a scheduled tournament opens for manual start at the exact server deadline', () => {
  const { room, change, tournaments } = tournamentRoom();
  const lobby = change('alice', { ...create, delayMinutes: 5 }, 1234);
  const { id } = lobby;
  const startsAt = 301_234;
  expect(lobby).toMatchObject({ createdAt: 1234, startsAt, first: null });
  for (const actor of PEOPLE.slice(1))
    change(actor, { operation: 'join', id }, 2000);
  const expected = tournamentRevision({ players: [...PEOPLE], first: null });
  const start = { operation: 'start', id, expected } as const;
  expect(room.deliver('alice', ChangeTournament(start), startsAt - 1).ok).toBe(
    false
  );
  const started = change('alice', start, startsAt);
  expect(started).toEqual({ ...lobby, players: [...PEOPLE], first: 0 });
  change(
    'alice',
    { operation: 'close', id, expected: tournamentRevision(started) },
    startsAt + 1
  );
  expect(tournaments()).toEqual([{ ...started, limit: 0 }]);
});

test('players can leave and the host can cancel before opening and create an unscheduled lobby', () => {
  const { change, tournaments } = tournamentRoom();
  const lobby = change('alice', { ...create, delayMinutes: 1 }, 0);
  const { id } = lobby;
  change('bob', { operation: 'join', id }, 1);
  expect(change('bob', { operation: 'leave', id }, 2)).toEqual(lobby);
  change(
    'alice',
    { operation: 'close', id, expected: tournamentRevision(lobby) },
    3
  );
  expect(tournaments()).toEqual([]);
  const immediate = change('alice', create, 4);
  expect(immediate).not.toHaveProperty('startsAt');
  expect(tournaments()).toEqual([immediate]);
});
