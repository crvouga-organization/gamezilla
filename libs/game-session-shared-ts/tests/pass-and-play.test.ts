import { expect, test } from 'bun:test';
import { defineGame } from '@libs/game-session-shared-ts/game-definition';
import { gameSessionPlayingSide } from '@libs/game-session-shared-ts/game-session-state';
import { fourSeatRoom } from './four-seat-room';
import { handDrawRules } from './hand-draw';
import { secretPickRules } from './secret-pick';

function sharedBoard() {
  const room = fourSeatRoom();
  const host = 'alice';
  room.send(host, { operation: 'create', mode: 'vs-human' });
  for (const side of ['black', 'red', 'blue'] as const) {
    expect(room.send(host, { operation: 'local', side }).ok).toBe(true);
  }
  room.send(host, { operation: 'clock', minutes: 3, increment: 2 });
  room.send(host, { operation: 'ready' });
  expect(room.send(host, { operation: 'start' }).ok).toBe(true);
  return room;
}

test('four shared turns use independent clocks, reject observers and remain playable after seat rotation', () => {
  const room = sharedBoard();
  const turns = ['white', 'black', 'red', 'blue', 'white'] as const;
  for (const [ply, side] of turns.entries()) {
    const current = room.current();
    expect(gameSessionPlayingSide(current, 'alice')).toBe(side);
    const action = { operation: 'move', ply, uci: 'advance' } as const;
    const now = (ply + 1) * 1000;
    expect(room.send('bob', action, now).ok).toBe(false);
    expect(room.current()).toEqual(current);
    expect(room.send('alice', action, now).ok).toBe(true);
    expect(room.send('alice', action, now).ok).toBe(false);
  }
  expect(room.current()).toMatchObject({
    outcome: 'white wins by finish line',
    remaining: { white: 182000, black: 181000, red: 181000, blue: 181000 },
  });
  expect(room.send('alice', { operation: 'rematch' }, 6000).ok).toBe(true);
  expect(room.current()).toMatchObject({
    white: { kind: 'local' },
    black: { person: 'alice' },
    minutes: 3,
    increment: 2,
  });
  room.send('alice', { operation: 'ready' }, 6000);
  room.send('alice', { operation: 'start' }, 6000);
  expect(
    room.send('alice', { operation: 'move', ply: 0, uci: 'advance' }, 7000).ok
  ).toBe(true);
  expect(room.current().turn).toBe('black');
});

test('a local seat beyond the first pair cannot mix with invitations or remote occupants', () => {
  const { send, current } = fourSeatRoom();
  send('alice', { operation: 'create', mode: 'vs-human' });
  expect(send('alice', { operation: 'local', side: 'white' }).ok).toBe(false);
  expect(send('alice', { operation: 'local', side: 'blue' }).ok).toBe(true);
  const before = current();
  expect(send('bob', { operation: 'claim', side: 'red' }).ok).toBe(false);
  expect(
    send('alice', { operation: 'invite', side: 'black', person: 'bob' }).ok
  ).toBe(false);
  expect(current()).toEqual(before);
  expect(send('alice', { operation: 'open', side: 'blue' }).ok).toBe(true);
  expect(send('bob', { operation: 'claim', side: 'red' }).ok).toBe(true);
  expect(send('alice', { operation: 'local', side: 'blue' }).ok).toBe(false);
  expect(send('alice', { operation: 'local', side: 'red' }).ok).toBe(false);
});

test('private hands and private setups cannot offer shared turn control', () => {
  for (const rules of [handDrawRules, secretPickRules]) {
    expect(() =>
      defineGame({
        rules,
        capabilities: { 'vs-human': { localPlayers: true } },
        turnAutomation: {
          choose: () => null,
          perform: () => Promise.resolve(),
        },
      })
    ).toThrow('local players require a shared public board');
  }
});
