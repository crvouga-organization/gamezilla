import { expect, test } from 'bun:test';
import { ApplySpaceMembership } from '@libs/spaces-shared-ts/space-service-command';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { ROOM_SERVICE_IDENTITY } from '@pkgs/room-root-shared-ts/service-identity';
import {
  ChangeTournament,
  TournamentChanged,
  type TournamentRequest,
  tournamentRevision,
} from '../src/space-tournament';
import { fourSeatRoom, PEOPLE } from './four-seat-room';

function arena(room = fourSeatRoom()) {
  function change(actor: string, request: TournamentRequest) {
    const result = room.deliver(actor, ChangeTournament(request));
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    return present(result.events.find(TournamentChanged.is), 'change').payload;
  }
  let entry = change('alice', {
    operation: 'create',
    game: 'four-seat-race',
    format: 'arena',
    durationMinutes: 5,
  });
  const { id } = entry;
  for (const person of PEOPLE.slice(1))
    entry = change(person, { operation: 'join', id });
  const started = change('alice', {
    operation: 'start',
    id,
    expected: tournamentRevision(entry),
  });

  function depart(memberId: string, at = 1) {
    const result = room.deliver(
      ROOM_SERVICE_IDENTITY,
      ApplySpaceMembership({ memberId, change: 'left' }),
      at
    );
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    return result.events.filter(TournamentChanged.is).map((e) => e.payload);
  }
  function pair(previous: string | null = null) {
    const request = ChangeTournament({
      operation: 'pair',
      id,
      previous,
      players: [...PEOPLE],
    });
    expect(room.deliver('alice', request).ok).toBe(true);
  }
  return { room, started, depart, pair };
}

test('Arena withdrawals preserve registration and occur once per player before the cutoff', () => {
  const { room, started, depart } = arena();
  const bob = { person: 'bob', first: 0 };
  expect(depart('bob')).toEqual([{ ...started, withdrawals: [bob] }]);
  expect(
    room.deliver(
      ROOM_SERVICE_IDENTITY,
      ApplySpaceMembership({ memberId: 'bob', change: 'joined' }),
      2
    ).ok
  ).toBe(true);
  expect(depart('bob', 3)).toEqual([]);
  const end = present(started.endsAt, 'Arena deadline');
  expect(depart('carol', end - 1)).toEqual([
    { ...started, withdrawals: [bob, { person: 'carol', first: 0 }] },
  ]);
  expect(depart('dave', end)).toEqual([]);
});

test('an assigned player leaving cancels setup and withdraws after its absolute game index', () => {
  const room = fourSeatRoom();
  room.fill();
  expect(room.send('alice', { operation: 'cancel' }).ok).toBe(true);
  const { started, depart, pair } = arena(room);
  expect(started.first).toBe(1);
  pair(room.current().id);
  expect(room.current().black).toEqual({ kind: 'invitation', person: 'bob' });
  expect(depart('bob')).toEqual([
    { ...started, withdrawals: [{ person: 'bob', first: 2 }] },
  ]);
  expect(room.current().status).toBe('cancelled');
});

test('a casual setup during an Arena still reopens the departing seat', () => {
  const { room, started, depart } = arena();
  room.fill();
  expect(depart('bob')).toEqual([
    { ...started, withdrawals: [{ person: 'bob', first: 1 }] },
  ]);
  expect(room.current()).toMatchObject({
    status: 'configuring',
    black: { kind: 'open', person: '' },
  });
});

test('an archived Arena ignores later departures even before its deadline', () => {
  const { room, started, depart } = arena();
  const close = ChangeTournament({
    operation: 'close',
    id: started.id,
    expected: tournamentRevision(started),
  });
  expect(room.deliver('alice', close).ok).toBe(true);
  expect(depart('bob')).toEqual([]);
});

test('leaving an active Arena table keeps the multiplayer withdrawal result', () => {
  const { room, started, depart, pair } = arena();
  pair();
  for (const side of room.current().sides) {
    const seat = room.current()[side];
    if (seat.kind === 'invitation')
      expect(room.send(seat.person, { operation: 'accept', side }).ok).toBe(
        true
      );
  }
  for (const person of PEOPLE)
    expect(room.send(person, { operation: 'ready' }).ok).toBe(true);
  expect(room.send('alice', { operation: 'start' }).ok).toBe(true);
  expect(depart('bob')).toEqual([
    { ...started, withdrawals: [{ person: 'bob', first: 1 }] },
  ]);
  expect(room.current()).toMatchObject({
    tournamentId: started.id,
    status: 'completed',
    outcome: 'draw',
    outcomeReason: 'participant withdrew',
  });
});
