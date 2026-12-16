import { expect, test } from 'bun:test';
import {
  decodeQuoridor,
  pawnMoves,
  playQuoridor,
  quoridorDistance,
  quoridorGoal,
} from '@libs/quoridor-shared-ts/quoridor';
import {
  chooseQuoridorAction,
  evaluateQuoridor,
} from '@libs/quoridor-shared-ts/quoridor-bot';
import {
  quoridorHillRules,
  quoridorRules,
} from '@libs/quoridor-shared-ts/quoridor-rules';
import { present } from '@pkgs/assert-root-shared-ts/present';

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
  const scored = evaluateQuoridor(game);
  const unblocked = scored.find((entry) => entry.action === 'e3');
  expect(unblocked?.winningReply).toBe('e5');
  expect(unblocked?.winningSeat).toBe(2);
  expect(unblocked?.score).toBeLessThan(-90);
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

test('evaluate detects +3 seat winning threats in 4P Hill and bots block them', () => {
  const game = decodeQuoridor(
    'quoridor:1:hill:e2,a4,e8,h5,e3,a3,e7,g5,e2,a2,e8,f5'
  );
  const scored = evaluateQuoridor(game);
  const unblocked = scored.find((entry) => entry.action === 'e3');
  expect(unblocked?.winningReply).toBe('e5');
  expect(unblocked?.winningSeat).toBe(3);
  expect(unblocked?.score).toBeLessThan(-90);
  const best = present(scored[0], 'best action');
  expect(best.winningReply).toBeNull();
  const next = present(playQuoridor(game, best.action), 'legal block');
  expect(pawnMoves(next, 3)).not.toContain(40);
});

test('quoridorRules and quoridorHillRules populate action on recorded moves', () => {
  const classic = 'e2,e8,d6h';
  const classicMoves = quoridorRules.moves(
    `quoridor:1:classic:${classic}`,
    '',
    []
  );
  expect(classicMoves.map((move) => move.action)).toEqual(['e2', 'e8', 'd6h']);
  const hill = 'e2,b5,e8,h5,e5h';
  const hillMoves = quoridorHillRules.moves(`quoridor:1:hill:${hill}`, '', []);
  expect(hillMoves.map((move) => move.action)).toEqual([
    'e2',
    'b5',
    'e8',
    'h5',
    'e5h',
  ]);
});
