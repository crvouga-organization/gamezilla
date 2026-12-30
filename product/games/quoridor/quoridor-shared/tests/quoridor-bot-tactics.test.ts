import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import {
  decodeQuoridor,
  playQuoridor,
  replayQuoridor,
} from '@product/quoridor-shared/quoridor';
import {
  chooseQuoridorAction,
  evaluateQuoridor,
} from '@product/quoridor-shared/quoridor-bot';
import {
  quoridorDistance,
  quoridorGoal,
} from '@product/quoridor-shared/quoridor-geometry';
import { pawnMoves } from '@product/quoridor-shared/quoridor-movement';

test('stronger bots avoid stepping stones that give away a winning jump', () => {
  const game = decodeQuoridor(
    'quoridor:1:classic:d1,e8,e1,e7,d1,e6,e1,e5,d1,e4,e1,e3'
  );
  expect(chooseQuoridorAction(game, 'easy', () => 0)).toBe('e2');
  expect(
    evaluateQuoridor(game).find((entry) => entry.action === 'e2')?.winningReply
  ).toBe('e1');
  for (const difficulty of ['medium', 'hard'] as const) {
    const action = present(
      chooseQuoridorAction(game, difficulty, () => 0),
      'bot action'
    );
    const next = present(playQuoridor(game, action), 'legal reply');
    expect(
      pawnMoves(next).some((cell) => quoridorGoal(next, next.turn, cell))
    ).toBe(false);
  }
});

test('hard anticipates a jump in the center and spends a wall to gain time', () => {
  const game = decodeQuoridor('quoridor:1:classic:e2,e8,e3,e7,e4,e6');
  expect(chooseQuoridorAction(game, 'medium', () => 0)).toBe('e5');
  const choice = present(
    chooseQuoridorAction(game, 'hard', () => 0),
    'bot action'
  );
  const next = present(playQuoridor(game, choice), 'legal wall');
  expect(next.remaining[0]).toBe(9);
  expect(quoridorDistance(next, 0)).toBe(quoridorDistance(game, 0));
  expect(quoridorDistance(next, 1)).toBeGreaterThan(quoridorDistance(game, 1));
});

test('a hill bot defends against a winning move from a later seat', () => {
  const game = decodeQuoridor(
    'quoridor:1:hill:e2,a4,e8,i4,e3,a3,e7,i3,e2,a2,e6,i2'
  );
  for (const difficulty of ['medium', 'hard'] as const) {
    const choice = present(
      chooseQuoridorAction(game, difficulty, () => 0),
      'bot action'
    );
    const next = present(playQuoridor(game, choice), 'legal defense');
    expect(pawnMoves(game, 2)).toContain(40);
    expect(pawnMoves(next, 2)).not.toContain(40);
  }
});

test('hard accounts for a wall counter on a compact board', () => {
  const game = replayQuoridor('classic', ['c2', 'c4', 'b1h'], undefined, {
    size: 5,
    walls: 2,
  });
  expect(evaluateQuoridor(game)[0]?.action).toBe('d4');
  expect(chooseQuoridorAction(game, 'hard', () => 0)).toBe('b2h');
});

test('hard saves a wall when behind on stock and able to advance', () => {
  const game = decodeQuoridor('quoridor:1:classic:e4v,e8,e2,e7,e3,f7');
  expect(game.remaining).toEqual([9, 10]);
  expect(chooseQuoridorAction(game, 'hard', () => 0)).toBe('e4');
});
