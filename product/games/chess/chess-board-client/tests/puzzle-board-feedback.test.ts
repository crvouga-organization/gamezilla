import { describe, expect, test } from 'bun:test';
import { isSquare } from '@pkgs/chess-board-core-shared-ts/geometry';
import { participantInk } from '@pkgs/ui-root-shared-ts/color-palette';
import {
  PUZZLE_SOLUTION_ARROW_ID,
  puzzleBoardArrows,
  puzzleBoardFeedback,
} from '../src/chess-board/puzzle-policy';

// regression: chess-puzzle-hint-obscures-knight
test('the f3 hint leaves the knight center clear and preserves wrong-move feedback', () => {
  expect(puzzleBoardFeedback({ hint: 'f3', wrong: 'e4' })).toEqual({
    e4: { kind: 'cross' },
    f3: {
      kind: 'dot',
      corner: 'center',
      shape: 'outline',
      label: 'Hint: move this piece',
    },
  });
});

// regression: chess-puzzle-solution-covers-pieces
test('the f3-e5 solution uses a narrow translucent arrow while watcher suggestions retain their style', () => {
  const arrows = puzzleBoardArrows({
    solution: { from: 'f3', to: 'e5' },
    suggestions: [
      { by: 'watcher', from: 'c3', to: 'd5', contributors: ['watcher'] },
    ],
  });
  expect(arrows[0]).toEqual({
    from: 'f3',
    to: 'e5',
    id: 'puzzle-solution',
    thickness: 0.06,
    opacity: 0.8,
  });
  expect(arrows[1]).toEqual({
    from: 'c3',
    to: 'd5',
    id: 'rec:watcher',
    color: participantInk(['watcher'])('watcher'),
  });
});

// regression: chess-puzzle-solution-move-indistinct
test('the revealed f3-e5 move frames both pieces without covering their centers', () => {
  const marks = puzzleBoardFeedback({
    wrong: null,
    hint: null,
    solution: { from: 'f3', to: 'e5' },
  });
  expect(marks).toEqual({
    f3: {
      kind: 'dot',
      shape: 'outline',
      label: 'Solution: move from f3 to e5',
    },
    e5: { kind: 'dot', shape: 'outline', label: 'Solution destination: e5' },
  });
});

test('nullable solution endpoints do not invent a marked square', () => {
  for (const solution of [
    { from: null, to: 'e5' },
    { from: 'f3', to: null },
  ]) {
    expect(puzzleBoardFeedback({ wrong: null, hint: 'f3', solution })).toEqual({
      f3: {
        kind: 'dot',
        corner: 'center',
        shape: 'outline',
        label: 'Hint: move this piece',
      },
    });
  }
});

describe('chess puzzle arrows', () => {
  test('a suggestion names two squares of the board', () => {
    expect(isSquare('e2')).toBe(true);
    expect(isSquare('z9')).toBe(false);
  });

  test('the solution arrow comes first, then one coloured arrow per suggestion', () => {
    const arrows = puzzleBoardArrows({
      solution: { from: 'e2', to: 'e4' },
      suggestions: [
        {
          by: 'member-0',
          from: 'g1',
          to: 'f3',
          contributors: ['member-0', 'member-2'],
        },
        {
          by: 'member-2',
          from: 'b1',
          to: 'c3',
          contributors: ['member-0', 'member-2'],
        },
      ],
    });
    expect(arrows).toEqual([
      {
        from: 'e2',
        to: 'e4',
        id: PUZZLE_SOLUTION_ARROW_ID,
        thickness: 0.06,
        opacity: 0.8,
      },
      {
        from: 'g1',
        to: 'f3',
        color: participantInk(['member-0', 'member-2'])('member-0'),
        id: 'rec:member-0',
      },
      {
        from: 'b1',
        to: 'c3',
        color: participantInk(['member-0', 'member-2'])('member-2'),
        id: 'rec:member-2',
      },
    ]);
  });

  test('no arrows without a shown solution or a suggestion', () => {
    expect(puzzleBoardArrows({ solution: null, suggestions: [] })).toEqual([]);
  });
});

describe('puzzleBoardFeedback', () => {
  test('empty when nothing to show', () => {
    expect(puzzleBoardFeedback({ wrong: null, hint: null })).toEqual({});
  });

  test('wrong move: cross only on the square the move ended on', () => {
    expect(puzzleBoardFeedback({ wrong: 'e5', hint: null })).toEqual({
      e5: { kind: 'cross' },
    });
  });

  test('a hint dots the piece it picks', () => {
    expect(puzzleBoardFeedback({ wrong: null, hint: 'g1' })).toEqual({
      g1: {
        kind: 'dot',
        corner: 'center',
        shape: 'outline',
        label: 'Hint: move this piece',
      },
    });
  });
});
