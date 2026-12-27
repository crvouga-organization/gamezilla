import { expect, test } from 'bun:test';
import { configureGameSession } from '@product/game-session-shared/game-session-configuration';
import { fourSeatRoom } from './four-seat-room';

function readyHost() {
  const room = fourSeatRoom();
  room.send('alice', { operation: 'create', mode: 'vs-human' });
  room.send('alice', { operation: 'ready' });
  return room;
}

// regression: friend-seat-change-resets-readiness
test('filling waiting seats keeps everyone ready, and taking a seat is agreeing to play', () => {
  const room = readyHost();
  room.send('alice', { operation: 'invite', side: 'black', person: 'bob' });
  expect(room.current().ready).toEqual(['white']);
  room.send('bob', { operation: 'accept', side: 'black' });
  expect(room.current().ready).toEqual(['white', 'black']);
  room.send('carol', { operation: 'claim', side: 'red' });
  expect(room.current().ready).toEqual(['white', 'black', 'red']);
});

test('a declined or withdrawn invitation keeps everyone ready', () => {
  const room = readyHost();
  const invite = { operation: 'invite', side: 'black', person: 'bob' } as const;
  room.send('alice', invite);
  room.send('bob', { operation: 'decline', side: 'black' });
  expect(room.current().black.kind).toBe('open');
  expect(room.current().ready).toEqual(['white']);
  room.send('alice', invite);
  room.send('alice', { operation: 'revoke', side: 'black' });
  expect(room.current().ready).toEqual(['white']);
});

test.each([
  ['bob leaving', 'bob', { operation: 'release', side: 'black' }],
  ['a seat closing', 'alice', { operation: 'close', side: 'red' }],
  ['a new clock', 'alice', { operation: 'clock', minutes: 5, increment: 2 }],
] as const)('%s asks everyone to agree again', (_change, actor, choice) => {
  const room = readyHost();
  room.send('bob', { operation: 'claim', side: 'black' });
  expect(room.current().ready).toEqual(['white', 'black']);
  room.send(actor, choice);
  expect(room.current().ready).toEqual([]);
});

test('a bot arriving asks everyone to agree again', () => {
  const game = readyHost().current();
  const { id: gameId, revision } = game;
  expect(
    configureGameSession(
      game,
      {
        operation: 'difficulty',
        side: 'red',
        difficulty: 'easy',
        gameId,
        revision,
      },
      'alice'
    )
  ).toMatchObject({ red: { kind: 'bot' }, ready: [] });
});
