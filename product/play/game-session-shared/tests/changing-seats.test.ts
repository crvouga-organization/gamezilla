import { expect, test } from 'bun:test';
import { configureGameSession } from '@product/game-session-shared/game-session-configuration';
import type {
  GameSession,
  GameSessionParticipant,
} from '@product/game-session-shared/game-session-state';
import { newGameSession } from '@product/game-session-shared/game-session-state';
import { fourSeatRoom } from './four-seat-room';

const OPEN = { kind: 'open', person: '' } as const;
const seated = (person: string) => ({ kind: 'person', person }) as const;

function table() {
  const room = fourSeatRoom();
  room.send('alice', { operation: 'create', mode: 'vs-human' });
  room.send('alice', { operation: 'ready' });
  return room;
}

// regression: a-second-seat-was-refused
test('someone who has a seat moves when they sit down on an open one', () => {
  const room = table();
  expect(room.send('alice', { operation: 'claim', side: 'black' }).ok).toBe(
    true
  );
  expect(room.current()).toMatchObject({
    white: OPEN,
    black: seated('alice'),
    ready: ['black'],
  });
});

test('moving to another seat asks everyone else to agree again', () => {
  const room = table();
  room.send('bob', { operation: 'claim', side: 'black' });
  room.send('carol', { operation: 'claim', side: 'red' });
  expect(room.current().ready).toEqual(['white', 'black', 'red']);
  room.send('bob', { operation: 'claim', side: 'blue' });
  expect(room.current()).toMatchObject({
    black: OPEN,
    blue: seated('bob'),
    ready: ['blue'],
  });
});

test('an invited person who sits down elsewhere frees the seat that was kept for them', () => {
  const room = table();
  room.send('alice', { operation: 'invite', side: 'black', person: 'bob' });
  expect(room.send('bob', { operation: 'claim', side: 'red' }).ok).toBe(true);
  expect(room.current()).toMatchObject({ black: OPEN, red: seated('bob') });
});

test('nobody has two seats after sitting down on every one of them', () => {
  const room = table();
  for (const side of ['black', 'red', 'blue', 'black', 'red'] as const) {
    room.send('bob', { operation: 'claim', side });
    const { sides, ...game } = room.current();
    expect(sides.filter((each) => game[each].person === 'bob')).toEqual([side]);
  }
});

test('a seat that somebody else has is still refused', () => {
  const room = table();
  room.send('bob', { operation: 'claim', side: 'black' });
  const before = room.current();
  expect(room.send('carol', { operation: 'claim', side: 'black' }).ok).toBe(
    false
  );
  expect(room.send('bob', { operation: 'claim', side: 'white' }).ok).toBe(
    false
  );
  expect(room.current()).toEqual(before);
});

function hostTakesBlackFrom(holder: GameSessionParticipant): GameSession {
  const start = newGameSession({ id: 'g', creator: 'alice', position: 'p' });
  const game: GameSession = {
    ...start,
    black: holder,
    difficulty: { ...start.difficulty, white: 'easy', black: 'hard' },
    ready: ['white', 'black'],
  };
  const { id: gameId, revision } = game;
  return configureGameSession(
    game,
    { operation: 'take', side: 'black', gameId, revision },
    'alice'
  );
}

test.each([
  ['a friend', seated('bob')],
  ['somebody invited', { kind: 'invitation', person: 'bob' }],
  ['a bot', { kind: 'bot', person: '' }],
  ['a player on the same device', { kind: 'local', person: '' }],
  ['nobody', OPEN],
] as const)(
  'the host who takes a side trades places with %s',
  (_who, holder) => {
    expect(hostTakesBlackFrom(holder)).toMatchObject({
      white: holder,
      black: seated('alice'),
      difficulty: { white: 'hard', black: 'easy' },
      ready: [],
      revision: 1,
    });
  }
);
