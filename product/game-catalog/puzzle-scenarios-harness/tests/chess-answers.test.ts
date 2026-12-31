import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { CHESS_PLAYABLE } from '@product/chess-root-harness/chess-playable';
import { actionsSolvePuzzle } from '@product/game-puzzle-shared/solved-line';
import { madeLine } from '../src/chess-lines';

const { turnGame } = CHESS_PLAYABLE.shared;
const game = {
  rules: turnGame.rules,
  puzzles: present(turnGame.capabilities.puzzles, 'chess puzzles'),
};
const fixtures = [
  ...present(CHESS_PLAYABLE.fixtures.puzzles, 'known chess solutions'),
  ...(CHESS_PLAYABLE.fixtures.morePuzzles ?? []),
];

for (const { record, solution, wrongMove, refusedMove } of fixtures) {
  test(`${record.id} accepts the complete solver record and rejects every unfinished prefix`, () => {
    const solves = (actions: readonly string[]) =>
      actionsSolvePuzzle({ game, ...record, actions });
    for (let length = 0; length < solution.length; length++)
      expect(solves(solution.slice(0, length))).toBe(false);
    expect(solves(solution)).toBe(true);
    expect(solves([...solution, ...solution])).toBe(false);
    for (const { at, action } of [wrongMove, refusedMove]) {
      const changed = [...solution];
      changed[(at - 1) / 2] = action;
      expect(solves(changed)).toBe(false);
    }
  });
}

test('a transposed clearance and a faster mate count on replay of the original puzzle', () => {
  const clearance = present(
    fixtures.find(({ record }) => record.id === 'TwoRk'),
    'two-rook clearance'
  ).record;
  const mate = present(
    fixtures.find(({ record }) => record.id === 'Laddr'),
    'hook mate'
  ).record;
  expect(actionsSolvePuzzle({ game, ...clearance, actions: ['h1h5'] })).toBe(
    false
  );
  expect(
    actionsSolvePuzzle({ game, ...clearance, actions: ['h1h5', 'a1a5'] })
  ).toBe(true);
  expect(actionsSolvePuzzle({ game, ...mate, actions: ['b7b8'] })).toBe(true);
});

test('a made puzzle follows standard chess whichever start it is drawn from', () => {
  for (let start = 0; start < 40; start++) {
    const puzzle = madeLine([start, 0]);
    const actions = puzzle.line.filter((_, at) => at % 2 === 1);
    expect(actionsSolvePuzzle({ game, ...puzzle, actions })).toBe(true);
  }
});
