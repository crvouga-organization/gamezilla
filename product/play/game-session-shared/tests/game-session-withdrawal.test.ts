import { describe, expect, test } from 'bun:test';
import { createSpaceFeed } from '@libs/spaces-shared-ts/space-feed';
import { ApplySpaceMembership } from '@libs/spaces-shared-ts/space-service-command';
import type { Message } from '@pkgs/message-shared-ts/message';
import { ROOM_SERVICE_IDENTITY } from '@pkgs/room-root-shared-ts/service-identity';
import type { HandleResult } from '@pkgs/room-root-shared-ts/types';
import { gameSessionFeedProjector } from '../src/game-session-feed';
import {
  GameSessionWithdrawalsAttr,
  gameSessionEarlyEnd,
  gameSessionEarlyEndOf,
} from '../src/game-session-withdrawal';
import { fourSeatRoom } from './four-seat-room';

type Room = ReturnType<typeof fourSeatRoom>;

function playing(minutes = 5) {
  const room = fourSeatRoom();
  room.fill();
  room.send('alice', { operation: 'clock', minutes, increment: 0 });
  for (const person of ['alice', 'bob', 'carol', 'dave'])
    room.send(person, { operation: 'ready' });
  expect(room.send('alice', { operation: 'start' }).ok).toBe(true);
  return room;
}

function leave(room: Room, memberId: string, by: string) {
  return room.deliver(
    ROOM_SERVICE_IDENTITY,
    ApplySpaceMembership({ memberId, change: 'left', by })
  );
}

const ended = (room: Room) => gameSessionEarlyEnd(room.state(), room.current());

function told(result: HandleResult) {
  const events: readonly Message[] = result.ok ? result.events : [];
  return createSpaceFeed([gameSessionFeedProjector])(
    events.map((event, index) => ({
      seq: index + 1,
      actor: { id: 'carol', clientId: 'c' },
      event,
    }))
  ).map((item) => item.event);
}

describe('a table of more than two that ends early', () => {
  // regression: hearts-resignation-told-as-draw
  test('keeps who resigned, for the result and for the space', () => {
    const room = playing();
    const result = room.send('carol', { operation: 'resign' });
    expect(room.current()).toMatchObject({
      status: 'completed',
      outcome: 'draw',
      outcomeReason: 'participant withdrew',
    });
    expect(ended(room)).toEqual({ side: 'red', how: 'resigned' });
    expect(told(result).at(-1)).toMatchObject({
      kind: 'game-ended',
      endedBy: { personId: 'carol', how: 'resigned' },
    });
  });

  test('tells a player who left apart from one who was removed', () => {
    const left = playing();
    leave(left, 'bob', 'bob');
    expect(ended(left)).toEqual({ side: 'black', how: 'left' });
    const removed = playing();
    leave(removed, 'bob', 'alice');
    expect(ended(removed)).toEqual({ side: 'black', how: 'removed' });
  });

  test('names the player whose clock ran out', () => {
    const room = playing(1);
    room.send('alice', { operation: 'move', uci: 'advance', ply: 0 });
    expect(room.expire(60_000).ok).toBe(true);
    expect(room.current().outcomeReason).toBe('timeout');
    expect(ended(room)).toEqual({ side: 'black', how: 'timeout' });
  });

  test('forgets withdrawals from games it no longer keeps', () => {
    const room = playing();
    room.send('carol', { operation: 'resign' });
    const [kept] = GameSessionWithdrawalsAttr.from(room.state()).games;
    expect(kept?.gameId).toBe(room.current().id);
    for (const person of ['alice', 'bob', 'carol', 'dave'])
      room.send(person, { operation: 'rematch' });
    room.send('dave', { operation: 'resign' });
    expect(
      GameSessionWithdrawalsAttr.from(room.state()).games.map(
        (each) => each.how
      )
    ).toEqual(['resigned', 'resigned']);
    expect(ended(room)).toEqual({ side: 'white', how: 'resigned' });
  });
});

test('an agreed draw is a draw, and an old record without a name stays unknown', () => {
  const room = playing();
  room.send('alice', { operation: 'offer' });
  for (const person of ['bob', 'carol', 'dave'])
    room.send(person, { operation: 'agree' });
  expect(room.current().outcome).toBe('draw');
  expect(ended(room)).toBeNull();
  expect(
    gameSessionEarlyEndOf(
      { ...room.current(), outcomeReason: 'participant withdrew' },
      null
    )
  ).toEqual({ side: null, how: 'withdrew' });
});
