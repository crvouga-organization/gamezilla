import { expect, test } from 'bun:test';
import { assertProperty } from '@platform/property-shared/assert-property';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import type { GameSessionInput } from '@product/game-session-shared/game-session-choice';
import { configuredGameSession } from '@product/game-session-shared/game-session-options';
import {
  type GameSession,
  newGameSession,
} from '@product/game-session-shared/game-session-state';
import fc from 'fast-check';
import { fourSeatRoom, PEOPLE } from './four-seat-room';
import { bots, rules } from './reference-game';

const SIDES = ['white', 'black', 'red', 'blue'] as const;

function tableOf(...guests: readonly (readonly [string, 'black' | 'red'])[]) {
  const room = fourSeatRoom();
  room.send('alice', { operation: 'create', mode: 'vs-human' });
  room.send('alice', { operation: 'ready' });
  for (const [guest, side] of guests)
    room.send(guest, { operation: 'claim', side });
  return room;
}

function holders(game: GameSession) {
  return game.sides.map((side) => game[side].person || game[side].kind);
}

function seatedPeople(game: GameSession) {
  return game.sides.flatMap((side) =>
    game[side].person ? [game[side].person] : []
  );
}

// regression: seated-player-refused-an-open-seat
test.each(['claim', 'take'] as const)(
  'a seated host who sends %s for an open seat moves there and keeps everyone ready',
  (operation) => {
    const room = tableOf(['bob', 'red']);
    const { revision } = room.current();
    expect(room.send('alice', { operation, side: 'black' }).ok).toBe(true);
    expect(holders(room.current())).toEqual(['open', 'alice', 'bob', 'open']);
    expect(room.current()).toMatchObject({
      ready: ['black', 'red'],
      revision: revision + 1,
    });
    expect(room.send('alice', { operation, side: 'white' }).ok).toBe(true);
    expect(holders(room.current())).toEqual(['alice', 'open', 'bob', 'open']);
    expect(room.current().ready).toEqual(['white', 'red']);
  }
);

test('a guest moves to another open seat and is as ready as before', () => {
  const room = tableOf(['bob', 'black']);
  room.send('bob', { operation: 'unready' });
  expect(room.send('bob', { operation: 'claim', side: 'blue' }).ok).toBe(true);
  expect(holders(room.current())).toEqual(['alice', 'open', 'open', 'bob']);
  expect(room.current().ready).toEqual(['white']);
});

test('an invited person who sits elsewhere is ready there and frees the reserved seat', () => {
  const room = tableOf();
  room.send('alice', { operation: 'invite', side: 'black', person: 'bob' });
  expect(room.send('bob', { operation: 'claim', side: 'red' }).ok).toBe(true);
  expect(holders(room.current())).toEqual(['alice', 'open', 'bob', 'open']);
  expect(room.current().ready).toEqual(['white', 'red']);
});

test('a host who takes a guest’s seat gives up their own, and both agree again', () => {
  const room = tableOf(['bob', 'black'], ['carol', 'red']);
  expect(room.current().ready).toEqual(['white', 'black', 'red']);
  expect(room.send('alice', { operation: 'take', side: 'black' }).ok).toBe(
    true
  );
  expect(holders(room.current())).toEqual(['bob', 'alice', 'carol', 'open']);
  expect(room.current().ready).toEqual([]);
});

test('a guest cannot take a seat that is held or reserved', () => {
  const room = tableOf(['bob', 'black']);
  room.send('alice', { operation: 'invite', side: 'red', person: 'carol' });
  const before = room.current();
  for (const side of ['white', 'red'] as const) {
    expect(room.send('bob', { operation: 'claim', side }).ok).toBe(false);
    expect(room.send('bob', { operation: 'take', side }).ok).toBe(false);
  }
  expect(room.current()).toEqual(before);
});

test('a bot keeps its strength when the creator takes its seat', () => {
  const games = createTurnGames([
    {
      rules,
      capabilities: {
        'vs-human': {},
        'vs-bot': { bots: { ...bots, difficulties: ['easy', 'hard'] } },
      },
    },
  ]);
  const choose = (game: GameSession, input: GameSessionInput) =>
    configuredGameSession(
      game,
      { ...input, gameId: game.id, revision: game.revision },
      'alice',
      games
    ).game;
  const table = newGameSession({
    creator: 'alice',
    id: 'table',
    mode: 'vs-bot',
    position: rules.initial(),
    sides: SIDES,
  });
  const hard = choose(table, {
    operation: 'difficulty',
    side: 'red',
    difficulty: 'hard',
  });
  const moved = choose(hard, { operation: 'take', side: 'red' });
  expect(holders(moved)).toEqual(['bot', 'bot', 'alice', 'bot']);
  expect(moved.difficulty).toMatchObject({
    white: 'hard',
    black: table.difficulty.black,
    red: table.difficulty.white,
  });
  expect(choose(moved, { operation: 'take', side: 'white' })).toMatchObject({
    white: hard.white,
    red: hard.red,
    difficulty: hard.difficulty,
  });
});

const seatChange = fc.record({
  actor: fc.constantFrom(...PEOPLE),
  side: fc.constantFrom(...SIDES),
  person: fc.constantFrom(...PEOPLE),
  operation: fc.constantFrom(
    'take',
    'claim',
    'invite',
    'accept',
    'decline',
    'release',
    'open',
    'close',
    'swap'
  ),
});

function seatInput({
  operation,
  side,
  person,
}: typeof seatChange extends fc.Arbitrary<infer Change>
  ? Change
  : never): GameSessionInput {
  if (operation === 'swap') return { operation };
  if (operation === 'invite') return { operation, side, person };
  return { operation, side };
}

test('no order of seat changes gives one person two seats', async () => {
  await assertProperty(
    'one seat per person',
    fc.property(fc.array(seatChange, { maxLength: 30 }), (changes) => {
      const room = tableOf();
      for (const change of changes) {
        const before = room.current();
        const { ok } = room.send(change.actor, seatInput(change));
        const people = seatedPeople(room.current());
        expect(new Set(people).size).toBe(people.length);
        if (!ok) expect(room.current()).toEqual(before);
        if (ok && (change.operation === 'take' || change.operation === 'claim'))
          expect(room.current()[change.side]).toEqual({
            kind: 'person',
            person: change.actor,
          });
      }
    })
  );
});
