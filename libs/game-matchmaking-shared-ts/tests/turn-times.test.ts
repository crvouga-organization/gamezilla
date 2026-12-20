import { expect, test } from 'bun:test';
import { playMultiplayerMove } from '@libs/game-matchmaking-shared-ts/game';
import { spendMultiplayerClock } from '@libs/game-matchmaking-shared-ts/multiplayer-clock';
import {
  decodeTurnTimes,
  encodeTurnTime,
} from '@libs/game-matchmaking-shared-ts/turn-times';
import { MULTISEAT_GAMES, multiseatGame } from './multiseat-fixture';

test('all four opening moves are unmeasured and the winning turn is timed', () => {
  let game = multiseatGame();
  let text = '';
  for (const nowMs of [1000, 2000, 3000, 4000, 5250, 5250, 10_250]) {
    const before = game;
    game = playMultiplayerMove(
      before,
      { actorId: before.turn, revision: before.revision, uci: 'step', nowMs },
      MULTISEAT_GAMES
    ).game;
    const segment = encodeTurnTime(before, game);
    if (game.revision <= 4) expect(segment).toBeUndefined();
    text += segment ?? '';
  }
  expect(game.outcome).toBe('red');
  expect(text).toBe('5,white,1250,180750;6,black,0,182000;7,red,5000,177000;');
  expect(decodeTurnTimes(text, game.revision)).toEqual([
    null,
    null,
    null,
    null,
    { side: 'white', spentMs: 1250, remainingMs: 180_750 },
    { side: 'black', spentMs: 0, remainingMs: 182_000 },
    { side: 'red', spentMs: 5000, remainingMs: 177_000 },
  ]);
});

test.each([
  { time_control: 'unknown' },
  { time_control: null },
  { time_control: 'four-seat-reference/1d' },
  { paused_at_ms: 500 },
  { setup_ready: 'white' },
  { clock_at_ms: null },
])('does not record a turn without a running game clock %j', (patch) => {
  const before = multiseatGame({ revision: 4, ...patch });
  const after = { ...spendMultiplayerClock(before, 1000), revision: 5 };
  expect(encodeTurnTime(before, after)).toBeUndefined();
});

test('only a single move with a possible balance change can add a reading', () => {
  const before = multiseatGame({ revision: 4 });
  const after = { ...spendMultiplayerClock(before, 1000), revision: 5 };
  expect(encodeTurnTime(before, before)).toBeUndefined();
  expect(encodeTurnTime(before, { ...after, revision: 6 })).toBeUndefined();
  expect(
    encodeTurnTime(before, { ...after, white_ms: 182_001 })
  ).toBeUndefined();
});

test('legacy gaps preserve the original move numbers', () => {
  expect(decodeTurnTimes('3,white,300,59700;5,blue,800,59200;', 6)).toEqual([
    null,
    null,
    { side: 'white', spentMs: 300, remainingMs: 59_700 },
    null,
    { side: 'blue', spentMs: 800, remainingMs: 59_200 },
    null,
  ]);
});

test('missing or malformed readings never produce a partial timeline', () => {
  const first = '3,white,1000,59000;';
  for (const text of [
    null,
    undefined,
    '',
    '0,white,0,0;',
    '6,black,1,100;',
    first + first,
    first + '2,black,1,100;',
    first + '4,green,1,100;',
    first + '4,black,-1,100;',
    first + '4,black,10,-1;',
    first + '4,black,NaN,100;',
    first + '4,black,10,100',
    first + '4,black,10,9007199254740992;',
    first + '4,black,100;',
    first + '4,black,10,100,extra;',
  ])
    expect(decodeTurnTimes(text, 5)).toBeUndefined();
});
