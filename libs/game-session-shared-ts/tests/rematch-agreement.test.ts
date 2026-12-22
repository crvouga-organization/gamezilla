import { expect, test } from 'bun:test';
import {
  ApplySpaceMembership,
  ApplySpaceRestrictions,
  ObserveSpacePresence,
} from '@libs/spaces-shared-ts/space-service-command';
import { ROOM_PRESENCE_IDENTITY } from '@pkgs/room-root-shared-ts/builtin';
import { ROOM_SERVICE_IDENTITY } from '@pkgs/room-root-shared-ts/service-identity';
import {
  gameSessionRematch,
  gameSessionRematchStanding,
} from '../src/game-session-rematch';
import { GameSessionsAttr } from '../src/game-session-state';
import { fourSeatRoom, PEOPLE } from './four-seat-room';

type Room = ReturnType<typeof fourSeatRoom>;

function observe(room: Room, present: readonly string[], at = 0) {
  return room.deliver(
    ROOM_PRESENCE_IDENTITY,
    ObserveSpacePresence({ hostMemberId: 'alice', present: [...present] }),
    at
  );
}

function finishedTable(minutes = 5): Room {
  const room = fourSeatRoom();
  observe(room, PEOPLE);
  room.fill();
  room.send('alice', { operation: 'clock', minutes, increment: 2 });
  for (const person of PEOPLE) room.send(person, { operation: 'ready' });
  expect(room.send('alice', { operation: 'start' }).ok).toBe(true);
  expect(room.send('carol', { operation: 'resign' }).ok).toBe(true);
  expect(room.current().status).toBe('completed');
  return room;
}

function standing(room: Room, person: string) {
  return gameSessionRematchStanding(room.state(), room.current(), person);
}

function refusal(result: ReturnType<Room['send']>) {
  return result.ok ? '' : 'reason' in result.error ? result.error.reason : '';
}

test('any seated player may ask, and nothing starts until all have agreed', () => {
  const room = finishedTable();
  const finished = room.current();
  expect(standing(room, 'bob')).toMatchObject({ state: 'offer' });

  expect(room.send('bob', { operation: 'rematch' }).ok).toBe(true);
  expect(room.current()).toEqual(finished);
  expect(standing(room, 'bob')).toMatchObject({
    state: 'offered',
    agreed: 1,
    total: 4,
  });
  expect(standing(room, 'dave')).toMatchObject({ state: 'answer', by: 'bob' });

  expect(room.send('dave', { operation: 'rematch' }).ok).toBe(true);
  expect(room.send('alice', { operation: 'rematch' }).ok).toBe(true);
  expect(room.current().id).toBe(finished.id);

  expect(room.send('carol', { operation: 'rematch' }, 9_000).ok).toBe(true);
  expect(room.current()).toMatchObject({
    status: 'active',
    white: finished.blue,
    black: finished.white,
    red: finished.black,
    blue: finished.red,
    minutes: 5,
    increment: 2,
    moves: [],
    startedAt: 9_000,
  });
  expect(room.current().id).not.toBe(finished.id);
  expect(GameSessionsAttr.from(room.state()).history).toEqual([finished]);
  expect(gameSessionRematch(room.state(), room.current())).toMatchObject({
    agreed: [],
    declinedBy: '',
  });
});

test('asking twice counts one person once', () => {
  const room = finishedTable();
  room.send('bob', { operation: 'rematch' });
  expect(room.send('bob', { operation: 'rematch' }).ok).toBe(true);
  expect(standing(room, 'bob')).toMatchObject({ agreed: 1, total: 4 });
});

test('a watcher may neither ask for a rematch nor decline one', () => {
  const room = finishedTable();
  room.deliver(
    ROOM_SERVICE_IDENTITY,
    ApplySpaceMembership({ memberId: 'eve', change: 'joined' })
  );
  expect(refusal(room.send('eve', { operation: 'rematch' }))).toBe(
    'not a participant'
  );
  room.send('bob', { operation: 'rematch' });
  expect(refusal(room.send('eve', { operation: 'declineRematch' }))).toBe(
    'not a participant'
  );
  expect(standing(room, 'eve')).toMatchObject({ state: 'none' });
  expect(standing(room, 'dave')).toMatchObject({ state: 'answer' });
});

test('one player declining ends the request, and only they may reopen it', () => {
  const room = finishedTable();
  const finished = room.current();
  room.send('bob', { operation: 'rematch' });
  room.send('dave', { operation: 'rematch' });
  expect(room.send('carol', { operation: 'declineRematch' }).ok).toBe(true);
  expect(room.current()).toEqual(finished);
  expect(standing(room, 'bob')).toMatchObject({
    state: 'declined',
    by: 'carol',
  });
  expect(refusal(room.send('bob', { operation: 'rematch' }))).toBe(
    'rematch declined'
  );
  expect(standing(room, 'carol')).toMatchObject({ state: 'offer' });
  expect(room.send('carol', { operation: 'rematch' }).ok).toBe(true);
  expect(standing(room, 'bob')).toMatchObject({ state: 'answer', by: 'carol' });
});

test('a player who leaves the space ends the request for everyone', () => {
  const room = finishedTable();
  room.send('bob', { operation: 'rematch' });
  room.deliver(
    ROOM_SERVICE_IDENTITY,
    ApplySpaceMembership({ memberId: 'carol', change: 'left' })
  );
  expect(standing(room, 'bob')).toMatchObject({ state: 'left', by: 'carol' });
  expect(refusal(room.send('bob', { operation: 'rematch' }))).toBe(
    'a player left the space'
  );
  expect(room.send('alice', { operation: 'rematch' }).ok).toBe(true);
  expect(room.current()).toMatchObject({
    status: 'configuring',
    creator: 'alice',
    blue: { kind: 'open' },
    ready: [],
  });
});

test('an agreement lasts only while its owner is here', () => {
  const room = finishedTable();
  room.send('bob', { operation: 'rematch' });
  room.send('dave', { operation: 'rematch' });
  observe(room, ['alice', 'carol', 'dave'], 100);
  expect(standing(room, 'dave')).toMatchObject({ state: 'offered', agreed: 1 });
  expect(standing(room, 'alice')).toMatchObject({ state: 'answer' });
  observe(room, PEOPLE, 200);
  expect(standing(room, 'bob')).toMatchObject({ state: 'answer', by: 'dave' });
});

test('people who may not play together get no rematch', () => {
  const room = finishedTable();
  room.deliver(
    ROOM_SERVICE_IDENTITY,
    ApplySpaceRestrictions({ blocks: [['bob', 'dave']] })
  );
  expect(refusal(room.send('bob', { operation: 'rematch' }))).toBe(
    'rematch unavailable'
  );
});

test('against bots one press by the player starts the next game with the sides rotated', () => {
  const room = fourSeatRoom();
  observe(room, PEOPLE);
  room.send('alice', { operation: 'create', mode: 'vs-bot' });
  room.send('alice', { operation: 'ready' });
  room.send('alice', { operation: 'start' });
  room.send('alice', { operation: 'resign' });
  const finished = room.current();
  const result = room.send('alice', { operation: 'rematch' }, 4_000);
  expect(result.ok).toBe(true);
  expect(room.current()).toMatchObject({
    status: 'active',
    mode: 'vs-bot',
    creator: 'alice',
    white: { kind: 'bot' },
    black: { kind: 'person', person: 'alice' },
    startedAt: 4_000,
  });
  expect(room.current().id).not.toBe(finished.id);
  expect(result.ok && result.effects?.length).toBeGreaterThan(0);
});

test('a table that never started is set up again instead of started', () => {
  const room = fourSeatRoom();
  observe(room, PEOPLE);
  room.fill();
  expect(room.send('alice', { operation: 'cancel' }).ok).toBe(true);
  expect(room.send('alice', { operation: 'rematch' }).ok).toBe(true);
  expect(room.current()).toMatchObject({ status: 'configuring', ready: [] });
});

test('a request for an earlier game changes nothing', () => {
  const room = finishedTable();
  const old = room.current().id;
  for (const person of PEOPLE) room.send(person, { operation: 'rematch' });
  expect(room.current().status).toBe('active');
  expect(room.current().id).not.toBe(old);
  expect(refusal(room.send('bob', { operation: 'rematch' }))).toBe(
    'finish or cancel first'
  );
});
