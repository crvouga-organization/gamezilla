import { expect, test } from 'bun:test';
import { wordTilesFrame } from '@product/word-tiles-client/word-tiles-frame';
import {
  encodePosition,
  newPosition,
} from '@product/word-tiles-shared/word-tiles-position';
import { frameOffersDraws } from '@platform/turn-game-shared/game-frame';
import type { GameSide } from '@platform/turn-game-shared/game-rules';

const START = encodePosition(newPosition(2, 'enable1.90ef7a729517'));
const names: Partial<Record<GameSide, string>> = {
  white: 'avery',
  black: 'jordan_plays',
};
const nameOf = (side: GameSide) => names[side] ?? null;

// regression: word-tiles-turn-line-seat-colour
test('the turn line names the player to move, and says your turn to that player', () => {
  const frame = wordTilesFrame(2);
  expect(frame.turnStatus(START, 'white', [], nameOf)).toBe(
    'Your turn · 86 tiles in the bag'
  );
  expect(frame.turnStatus(START, 'black', [], nameOf)).toBe(
    'avery to play · 86 tiles in the bag'
  );
  expect(frame.turnStatus(START, null, [], nameOf)).toBe(
    'avery to play · 86 tiles in the bag'
  );
  expect(frame.turnStatus(START, null, [], () => null)).toBe(
    'Amber to play · 86 tiles in the bag'
  );
});

const line = (
  change: Partial<ReturnType<typeof newPosition>>,
  viewer: GameSide | null
) =>
  wordTilesFrame(2).turnStatus(
    encodePosition({ ...newPosition(2, 'enable1.90ef7a729517'), ...change }),
    viewer,
    [],
    nameOf
  );

test('the turn line says who must answer a play that waits for a challenge', () => {
  const pending = {
    turn: 1,
    ruleset: 'r1.double',
    pending: 'r1.double~play:g8C.h8A.i8T',
  };
  expect(line(pending, 'black')).toBe(
    'Accept or challenge · 86 tiles in the bag'
  );
  expect(line(pending, 'white')).toBe(
    'jordan_plays to accept or challenge · 86 tiles in the bag'
  );
});

test('the turn line says when the bag is empty', () => {
  expect(line({ bag: 0 }, 'white')).toBe('Your turn · Bag empty');
});

test('the turn line warns only when scoreless turns are close to ending the game', () => {
  expect(line({ scoreless: 2 }, 'white')).toBe(
    'Your turn · 86 tiles in the bag'
  );
  expect(line({ scoreless: 4 }, 'white')).toBe(
    'Your turn · 2 more scoreless turns end the game · 86 tiles in the bag'
  );
  expect(line({ scoreless: 5 }, 'black')).toBe(
    'avery to play · 1 more scoreless turn ends the game · 86 tiles in the bag'
  );
});

test('an unreadable game names no turn and offers no draw', () => {
  const frame = wordTilesFrame(2);
  const unreadable = 'wt2|not-a-position';
  expect(frame.turnStatus(unreadable, 'white', [], nameOf)).toBe(
    "This game can't be shown on this device."
  );
  expect(frameOffersDraws(frame, unreadable)).toBe(false);
  expect(frameOffersDraws(frame, START)).toBe(true);
});
