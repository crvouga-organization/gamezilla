import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import {setPausedGames} from '@platform/turn-game-shared/game-capabilities';
import { ROOM_SERVICE_IDENTITY } from '@platform/room-shared/service-identity';
import {
  ApplySpaceMembership,
  ApplySpaceRestrictions,
} from '@product/spaces-shared/space-service-command';
import {
  ChangeTournament,
  TournamentChanged,
  tournamentRevision,
} from '../src/space-tournament';
import { fourSeatRoom, PEOPLE } from './four-seat-room';

function readySwissTable() {
  const room = fourSeatRoom();
  const players = ['eve', 'fay', 'greg', 'henry'];
  for (const memberId of players)
    room.deliver(
      ROOM_SERVICE_IDENTITY,
      ApplySpaceMembership({ memberId, change: 'joined' })
    );
  const created = room.deliver(
    'alice',
    ChangeTournament({
      operation: 'create',
      game: 'four-seat-race',
      format: 'swiss',
    })
  );
  if (!created.ok) throw new Error(JSON.stringify(created.error));
  const { id } = present(
    created.events.find(TournamentChanged.is),
    'Swiss event'
  ).payload;
  const roster = [...PEOPLE, ...players];
  for (const person of roster.slice(1))
    expect(
      room.deliver(person, ChangeTournament({ operation: 'join', id })).ok
    ).toBe(true);
  const expected = tournamentRevision({ players: roster, first: null });
  expect(
    room.deliver(
      'alice',
      ChangeTournament({ operation: 'start', id, expected })
    ).ok
  ).toBe(true);
  const pair = ChangeTournament({
    operation: 'pair',
    id,
    players,
    previous: null,
  });
  expect(room.deliver('alice', pair).ok).toBe(true);
  for (const side of room.current().sides) {
    const person = room.current()[side].person;
    expect(room.send(person, { operation: 'accept', side }).ok).toBe(true);
  }
  for (const person of players)
    expect(room.send(person, { operation: 'ready' }).ok).toBe(true);
  const restrict = (blocks: [string, string][]) =>
    expect(
      room.deliver(ROOM_SERVICE_IDENTITY, ApplySpaceRestrictions({ blocks })).ok
    ).toBe(true);
  return { room, restrict, id };
}

test('a restriction between ready Swiss opponents blocks start without preventing release', () => {
  const { room, restrict } = readySwissTable();
  const before = room.current();
  restrict([['henry', 'greg']]);
  expect(room.send('alice', { operation: 'start' })).toMatchObject({
    ok: false,
    error: { reason: 'choices changed' },
  });
  expect(room.current()).toEqual(before);
  expect(room.current().tournamentId).toBeUndefined();
  expect(room.send('greg', { operation: 'release', side: 'red' }).ok).toBe(
    true
  );
  expect(room.current().red.kind).toBe('open');
});

test('restrictions include an unseated organizer only before play starts', () => {
  const { room, restrict, id } = readySwissTable();
  restrict([['alice', 'fay']]);
  expect(room.send('alice', { operation: 'start' }).ok).toBe(false);
  restrict([['alice', 'bob']]);
  expect(room.send('alice', { operation: 'start' }).ok).toBe(true);
  expect(room.current().tournamentId).toBe(id);
  restrict([['eve', 'henry']]);
  expect(
    room.send('eve', { operation: 'move', uci: 'advance', ply: 0 }).ok
  ).toBe(true);
  expect(room.current().status).toBe('active');
});

test('pausing new assignments leaves active games playable and resuming permits new sessions', () => {
 const room = fourSeatRoom();
 room.fill();
 expect(room.send('alice',{operation:'start'}).ok).toBe(true);
 const other = fourSeatRoom();
 setPausedGames(['four-seat-race']);
 try {
 expect(other.send('alice',{operation:'create',mode:'vs-human'}).ok).toBe(false);
 expect(room.send('alice',{operation:'move',uci:'advance',ply:0}).ok).toBe(true);
 } finally {setPausedGames([]);}
 expect(other.send('alice',{operation:'create',mode:'vs-human'}).ok).toBe(true);
});
