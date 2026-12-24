import { expect, test } from 'bun:test';
import { ChangeTournament, tournamentRevision } from '../src/space-tournament';
import { PEOPLE } from './four-seat-room';
import { create, tournamentRoom } from './tournament-room';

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
  const { refused, change, tournaments } = tournamentRoom();
  const lobby = change('alice', { ...create, delayMinutes: 5 }, 1234);
  const { id } = lobby;
  const startsAt = 301_234;
  expect(lobby).toMatchObject({ createdAt: 1234, startsAt, first: null });
  for (const actor of PEOPLE.slice(1))
    change(actor, { operation: 'join', id }, 2000);
  const expected = tournamentRevision({ players: [...PEOPLE], first: null });
  const start = { operation: 'start', id, expected } as const;
  refused('alice', start, startsAt - 1);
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

test('Arena duration belongs to the Arena format and the server sets its cutoff', () => {
  const arena = { ...create, format: 'arena' } as const;
  for (const durationMinutes of [5, 15, 30, 60])
    expect(
      ChangeTournament.validatePayload({ ...arena, durationMinutes })
    ).toBe(true);
  for (const durationMinutes of [undefined, 0, -1, 10, 5.5, 120, '15', null])
    expect(
      ChangeTournament.validatePayload({ ...arena, durationMinutes })
    ).toBe(false);
  for (const other of [
    create,
    { ...create, format: 'swiss' },
    { ...arena, endsAt: 10 },
  ])
    expect(
      ChangeTournament.validatePayload({ ...other, durationMinutes: 5 })
    ).toBe(false);
});

test('Arena countdown begins at actual kickoff, survives replay and archives even with no results', () => {
  const { change, tournaments } = tournamentRoom();
  const lobby = change(
    'alice',
    { ...create, format: 'arena', durationMinutes: 15, delayMinutes: 5 },
    0
  );
  expect(lobby).not.toHaveProperty('endsAt');
  const { id } = lobby;
  for (const actor of PEOPLE.slice(1))
    change(actor, { operation: 'join', id }, 1000);
  const expected = tournamentRevision({ players: [...PEOPLE], first: null });
  const started = change(
    'alice',
    { operation: 'start', id, expected },
    400_000
  );
  expect(started.endsAt).toBe(1_300_000);
  expect(tournaments()).toEqual([started]);
  change(
    'alice',
    { operation: 'close', id, expected: tournamentRevision(started) },
    1_300_000
  );
  expect(tournaments()).toEqual([{ ...started, limit: 0 }]);
});
