import { expect, test } from 'bun:test';
import { decideResourceGrant } from '@libs/permissions-shared-ts/decide-resource-grant';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { gameSessionCommandPermission } from '../src/game-session-permissions';
import {
  gameSessionEventReducer,
  gameSessionInitialAttrs,
} from '../src/game-session-router';
import {
  ChangeTournament,
  TournamentChanged,
  type TournamentRequest,
  TournamentsAttr,
  tournamentRevision,
} from '../src/space-tournament';
import { fourSeatRoom, PEOPLE } from './four-seat-room';

const expected = tournamentRevision({ players: [...PEOPLE], first: null });
const create = { operation: 'create', game: 'four-seat-race' } as const;

function tournamentRoom() {
  const room = fourSeatRoom();
  let replay = gameSessionInitialAttrs();
  function change(actor: string, request: TournamentRequest, at = 0) {
    const result = room.deliver(actor, ChangeTournament(request), at);
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    const changes = result.events.filter(TournamentChanged.is);
    expect(changes).toHaveLength(1);
    const event = present(changes[0], 'tournament change');
    replay = gameSessionEventReducer.dispatch(
      replay,
      undefined,
      event,
      (s) => s
    );
    return event.payload;
  }
  function refused(actor: string, request: TournamentRequest) {
    expect(room.deliver(actor, ChangeTournament(request)).ok).toBe(false);
  }
  return {
    room,
    change,
    refused,
    tournaments: () => TournamentsAttr.from(replay),
  };
}

test('the creator joins once and starting requires and locks a full roster', () => {
  const { change, refused, tournaments } = tournamentRoom();
  const lobby = change('alice', create, 42);
  const { id } = lobby;
  expect(lobby).toEqual({
    id: expect.any(String),
    game: create.game,
    players: ['alice'],
    seats: 4,
    first: null,
    limit: null,
    createdAt: 42,
  });
  const join = { operation: 'join', id } as const;
  const leave = { operation: 'leave', id } as const;
  refused('alice', create);
  refused('alice', join);
  refused('outsider', join);
  expect(change('bob', join).players).toEqual(['alice', 'bob']);
  refused('bob', join);
  expect(change('bob', leave)).toEqual(lobby);
  refused('bob', leave);
  change('bob', join);
  change('carol', join);
  refused('alice', { operation: 'start', expected, id });
  change('dave', join);
  refused('alice', {
    operation: 'start',
    id,
    expected: tournamentRevision({
      players: ['alice', 'bob', 'carol'],
      first: null,
    }),
  });
  const started = change('alice', { operation: 'start', expected, id });
  expect(started).toEqual({ ...lobby, players: [...PEOPLE], first: 0 });
  refused('alice', { operation: 'start', expected, id });
  refused('alice', { operation: 'close', id, expected });
  refused('bob', leave);
  refused('bob', join);
  expect(tournaments()).toEqual([started]);
});

test('cancelling a lobby removes it and stale commands cannot change its replacement', () => {
  const { change, refused, tournaments } = tournamentRoom();
  const { id } = change('alice', create);
  expect(
    change('alice', {
      operation: 'close',
      expected: tournamentRevision({ players: ['alice'], first: null }),
      id,
    })
  ).toMatchObject({
    first: null,
    limit: 0,
  });
  expect(tournaments()).toEqual([]);
  const next = change('alice', create);
  expect(next.id).not.toBe(id);
  refused('bob', { operation: 'join', id });
  refused('alice', { operation: 'leave', id });
  for (const person of PEOPLE.slice(1))
    change(person, { operation: 'join', id: next.id });
  refused('alice', { operation: 'start', expected, id });
  refused('alice', { operation: 'close', expected, id });
  expect(
    change('alice', { operation: 'start', expected, id: next.id }).players
  ).toEqual([...PEOPLE]);
});

test('start excludes earlier games and close preserves the exclusive limit across later games', () => {
  const { room, change, refused, tournaments } = tournamentRoom();
  const { id } = change('alice', create);
  for (const person of PEOPLE.slice(1))
    change(person, { operation: 'join', id });
  function playRound(blocked?: 'start' | 'close') {
    room.fill();
    expect(room.send('alice', { operation: 'start' }).ok).toBe(true);
    if (blocked)
      refused('alice', {
        operation: blocked,
        id,
        expected:
          blocked === 'start'
            ? expected
            : tournamentRevision({ players: [...PEOPLE], first: 1 }),
      });
    if (blocked === 'close') {
      expect(room.current().tournamentId).toBe(id);
      expect(room.send('alice', { operation: 'cancel' }).ok).toBe(false);
    } else expect(room.current().tournamentId).toBeUndefined();
    for (const [ply, actor] of [...PEOPLE, 'alice'].entries())
      expect(
        room.send(actor, { operation: 'move', uci: 'advance', ply }).ok
      ).toBe(true);
    expect(room.current().status).toBe('completed');
  }
  playRound('start');
  const started = change('alice', { operation: 'start', expected, id });
  expect(started.first).toBe(1);
  playRound('close');
  refused('alice', {
    operation: 'pair',
    players: [...PEOPLE],
    id,
    previous: room.current().id,
  });
  const closed = change('alice', {
    operation: 'close',
    expected: tournamentRevision(started),
    id,
  });
  expect(closed).toEqual({ ...started, limit: 2 });
  refused('alice', { operation: 'close', expected, id });
  playRound();
  const next = change('alice', create);
  expect(tournaments()).toEqual([next, closed]);
});

test('only the host controls tournaments while guests can join and leave', () => {
  const id = 'tournament';
  for (const request of [
    create,
    { operation: 'start', expected, id },
    { operation: 'close', expected, id },
    { operation: 'join', id },
    { operation: 'leave', id },
  ] as const) {
    const { key } = present(
      gameSessionCommandPermission(ChangeTournament(request)),
      'tournament permission'
    );
    const registration =
      request.operation === 'join' || request.operation === 'leave';
    expect(key).toBe(
      registration ? PERMISSION.gameSessionJoin : PERMISSION.gameSessionCreate
    );
    const allowed = (spacePresence: 'host' | 'guest' | null) =>
      decideResourceGrant({ actorId: 'bob', key, scope: { spacePresence } })
        .allowed;
    expect(allowed('host')).toBe(true);
    expect(allowed('guest')).toBe(registration);
    expect(allowed(null)).toBe(false);
  }
});

test('host sets up a full table with invitations, without taking another player’s seat', () => {
  const { change, room, refused } = tournamentRoom();
  const { id } = change('alice', create);
  const players = ['bob', 'carol', 'dave', 'alice'];
  const pair = { operation: 'pair', id, previous: null, players } as const;
  for (const actor of PEOPLE.slice(1)) change(actor, { operation: 'join', id });
  refused('alice', pair);
  change('alice', { operation: 'start', expected, id });
  refused('alice', { ...pair, players: ['bob', 'bob', 'carol', 'alice'] });
  refused('alice', { ...pair, players: ['bob', 'visitor', 'carol', 'alice'] });
  refused('alice', { ...pair, previous: 'old' });
  expect(room.deliver('alice', ChangeTournament(pair)).ok).toBe(true);
  expect(room.current()).toMatchObject({
    creator: 'alice',
    status: 'configuring',
    white: { kind: 'invitation', person: 'bob' },
    black: { kind: 'invitation', person: 'carol' },
    red: { kind: 'invitation', person: 'dave' },
    blue: { kind: 'person', person: 'alice' },
  });
  refused('alice', pair);
  refused('alice', { ...pair, previous: room.current().id });
  expect(gameSessionCommandPermission(ChangeTournament(pair))?.key).toBe(
    PERMISSION.gameSessionCreate
  );
});

test('tournament fixtures keep their advertised clock and ignore clock changes', () => {
  const { change, room } = tournamentRoom();
  const clock = { minutes: 3, increment: 2 };
  const { id } = change('alice', { ...create, clock });
  for (const actor of PEOPLE.slice(1)) change(actor, { operation: 'join', id });
  change('alice', { operation: 'start', expected, id });
  expect(
    room.deliver(
      'alice',
      ChangeTournament({
        operation: 'pair',
        id,
        previous: null,
        players: [...PEOPLE],
      })
    ).ok
  ).toBe(true);
  expect(room.current()).toMatchObject({ ...clock, tournamentClock: true });
  expect(
    room.send('alice', { operation: 'clock', minutes: 5, increment: 0 }).ok
  ).toBe(false);
  expect(room.send('alice', { operation: 'untimed' }).ok).toBe(false);
  expect(room.current()).toMatchObject(clock);
});

test('ordinary games need the agreed clock to score for a tournament', () => {
  for (const minutes of [0, 3]) {
    const { change, room } = tournamentRoom();
    const clock = { minutes, increment: 0 };
    const { id } = change('alice', { ...create, clock });
    for (const actor of PEOPLE.slice(1))
      change(actor, { operation: 'join', id });
    change('alice', { operation: 'start', expected, id });
    room.fill();
    expect(room.send('alice', { operation: 'start' }).ok).toBe(true);
    expect(room.current().tournamentId).toBe(minutes ? undefined : id);
  }
});
