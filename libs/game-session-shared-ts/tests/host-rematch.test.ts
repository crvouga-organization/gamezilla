import { expect, test } from 'bun:test';
import {
  ApplySpaceMembership,
  ObserveSpacePresence,
} from '@libs/spaces-shared-ts/space-service-command';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { ROOM_PRESENCE_IDENTITY } from '@pkgs/room-root-shared-ts/builtin';
import { ROOM_SERVICE_IDENTITY } from '@pkgs/room-root-shared-ts/service-identity';
import { GameSessionsChanged } from '../src/game-session-commands';
import {
  ChangeTournament,
  TournamentChanged,
  type TournamentRequest,
  tournamentRevision,
} from '../src/space-tournament';
import { fourSeatRoom, PEOPLE } from './four-seat-room';

function transferHost(
  room: ReturnType<typeof fourSeatRoom>,
  members: string[]
) {
  const result = room.deliver(
    ROOM_PRESENCE_IDENTITY,
    ObserveSpacePresence({ hostMemberId: 'bob', present: members })
  );
  expect(result.ok).toBe(true);
}

function transferAfterDeparture(room: ReturnType<typeof fourSeatRoom>) {
  const leave = ApplySpaceMembership({ memberId: 'alice', change: 'left' });
  expect(room.deliver(ROOM_SERVICE_IDENTITY, leave).ok).toBe(true);
  transferHost(room, PEOPLE.slice(1));
}

test('after the creator leaves, the new host can cancel setup or start with a replacement player', () => {
  const room = fourSeatRoom();
  room.fill();
  expect(room.send('alice', { operation: 'start' }).ok).toBe(true);
  expect(room.send('carol', { operation: 'resign' }).ok).toBe(true);
  const finished = room.current();
  transferAfterDeparture(room);

  const result = room.send('bob', { operation: 'rematch' });
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  const event = present(result.events.find(GameSessionsChanged.is), 'rematch');
  expect(event.payload.games.history).toEqual([finished]);
  expect(room.current()).toMatchObject({
    creator: 'bob',
    status: 'configuring',
    white: finished.blue,
    black: { kind: 'open', person: '' },
    red: finished.black,
    blue: finished.red,
    ready: [],
  });
  expect(room.send('carol', { operation: 'cancel' }).ok).toBe(false);
  expect(room.send('bob', { operation: 'cancel' }).ok).toBe(true);
  expect(room.current().status).toBe('cancelled');

  expect(room.send('bob', { operation: 'rematch' }).ok).toBe(true);
  const join = ApplySpaceMembership({ memberId: 'eve', change: 'joined' });
  expect(room.deliver(ROOM_SERVICE_IDENTITY, join).ok).toBe(true);
  expect(room.send('eve', { operation: 'claim', side: 'red' }).ok).toBe(true);
  for (const person of ['bob', 'carol', 'dave', 'eve'])
    expect(room.send(person, { operation: 'ready' }).ok).toBe(true);
  expect(room.send('carol', { operation: 'start' }).ok).toBe(false);
  expect(room.send('bob', { operation: 'start' }).ok).toBe(true);
  expect(room.current().status).toBe('active');
});

test('a new host can start a rematch of a scored fixture without scoring the same players twice', () => {
  const room = fourSeatRoom();
  function change(actor: string, request: TournamentRequest) {
    const result = room.deliver(actor, ChangeTournament(request));
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    return present(result.events.find(TournamentChanged.is), 'change').payload;
  }
  let cup = change('alice', { operation: 'create', game: 'four-seat-race' });
  for (const actor of PEOPLE.slice(1))
    cup = change(actor, { operation: 'join', id: cup.id });
  change('alice', {
    operation: 'start',
    id: cup.id,
    expected: tournamentRevision(cup),
  });
  room.fill();
  expect(room.send('alice', { operation: 'start' }).ok).toBe(true);
  for (const [ply, actor] of [...PEOPLE, 'alice'].entries())
    expect(
      room.send(actor, { operation: 'move', uci: 'advance', ply }).ok
    ).toBe(true);
  expect(room.current()).toMatchObject({
    status: 'completed',
    tournamentId: cup.id,
  });

  transferHost(room, [...PEOPLE]);
  expect(room.send('bob', { operation: 'rematch' }).ok).toBe(true);
  expect(room.current().black.person).toBe('alice');
  expect(room.current().tournamentId).toBeUndefined();
  for (const actor of PEOPLE)
    expect(room.send(actor, { operation: 'ready' }).ok).toBe(true);
  expect(room.send('alice', { operation: 'start' }).ok).toBe(false);
  expect(room.send('bob', { operation: 'start' }).ok).toBe(true);
  expect(room.current().tournamentId).toBeUndefined();
});

test.each(['local', 'bot'] as const)(
  'a transferred host can start or cancel a %s rematch while the former host stays',
  (kind) => {
    const room = fourSeatRoom();
    const mode = kind === 'bot' ? 'vs-bot' : 'vs-human';
    expect(room.send('alice', { operation: 'create', mode }).ok).toBe(true);
    if (kind === 'local') {
      for (const side of ['black', 'red', 'blue'] as const)
        expect(room.send('alice', { operation: 'local', side }).ok).toBe(true);
    }
    room.send('alice', { operation: 'clock', minutes: 3, increment: 2 });
    room.send('alice', { operation: 'ready' });
    expect(room.send('alice', { operation: 'start' }).ok).toBe(true);
    expect(room.send('alice', { operation: 'resign' }).ok).toBe(true);
    transferHost(room, [...PEOPLE]);

    expect(room.send('bob', { operation: 'rematch' }).ok).toBe(true);
    expect(room.current()).toMatchObject({
      creator: 'bob',
      white: { kind },
      black: { kind: 'person', person: 'bob' },
      red: { kind },
      blue: { kind },
      minutes: 3,
      increment: 2,
    });
    expect(room.send('bob', { operation: 'cancel' }).ok).toBe(true);
    expect(room.send('bob', { operation: 'rematch' }).ok).toBe(true);
    expect(room.send('bob', { operation: 'ready' }).ok).toBe(true);
    expect(room.send('bob', { operation: 'start' }).ok).toBe(true);
    expect(room.current().status).toBe('active');
  }
);

test('a bot rematch keeps the bots and seats the new host when the only player has left', () => {
  const room = fourSeatRoom();
  expect(room.send('alice', { operation: 'create', mode: 'vs-bot' }).ok).toBe(
    true
  );
  expect(room.send('alice', { operation: 'ready' }).ok).toBe(true);
  expect(room.send('alice', { operation: 'start' }).ok).toBe(true);
  expect(room.send('alice', { operation: 'resign' }).ok).toBe(true);
  transferAfterDeparture(room);
  expect(room.send('bob', { operation: 'rematch' }).ok).toBe(true);
  expect(room.current()).toMatchObject({
    creator: 'bob',
    white: { kind: 'bot' },
    black: { kind: 'person', person: 'bob' },
    red: { kind: 'bot' },
    blue: { kind: 'bot' },
  });
  expect(room.send('bob', { operation: 'ready' }).ok).toBe(true);
  expect(room.send('bob', { operation: 'start' }).ok).toBe(true);
});
