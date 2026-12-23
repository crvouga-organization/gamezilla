import { expect, test } from 'bun:test';
import {
  sokobanPuzzleContent,
  sokobanReplay,
} from '@libs/sokoban-shared-ts/sokoban-puzzle-content';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { rowsText } from './sokoban-fixtures';

const lane = rowsText('########', '#@ $  .#', '########');
const moves = 'rlrrlrrr';

function savedState(definition: string, actions: string) {
  const { rules } = sokobanPuzzleContent;
  let result = rules.initial(definition);
  for (const action of actions) {
    if (!result.accepted) throw new Error('Invalid fixture');
    result = rules.apply(definition, result.state, action);
  }
  if (!result.accepted) throw new Error('Invalid fixture');
  return result.state;
}

function replayOf(definition: string, actions: string) {
  return present(
    sokobanReplay(
      definition,
      savedState(definition, actions),
      actions.split('')
    ),
    'solved replay'
  );
}

test('keeps detours and jumps strictly between pushes, including adjacent pushes', () => {
  const replay = replayOf(lane, moves);
  expect(replay.moves).toBe(8);
  expect(replay.pushes).toBe(3);
  expect(replay.directions).toEqual([
    'right',
    'left',
    'right',
    'right',
    'left',
    'right',
    'right',
    'right',
  ]);
  expect(replay.frame(0)).toMatchObject({
    moves: 0,
    pushes: 0,
    previousPush: undefined,
    nextPush: 4,
    board: { worker: { x: 1, y: 1 }, crates: [{ x: 3, y: 1 }] },
  });
  expect(replay.frame(2).board.worker).toEqual(replay.frame(0).board.worker);
  expect(replay.frame(4)).toMatchObject({
    moves: 4,
    pushes: 1,
    previousPush: undefined,
    nextPush: 7,
    push: { from: 'D2', to: 'E2', reachedGoal: false },
  });
  expect(replay.frame(5)).toMatchObject({
    pushes: 1,
    push: undefined,
    previousPush: 4,
    nextPush: 7,
  });
  expect(replay.frame(7)).toMatchObject({
    pushes: 2,
    previousPush: 4,
    nextPush: 8,
  });
  expect(replay.frame(8)).toMatchObject({
    moves: 8,
    pushes: 3,
    previousPush: 7,
    nextPush: undefined,
    push: { from: 'F2', to: 'G2', reachedGoal: true },
    board: { worker: { x: 5, y: 1 }, crates: [{ x: 6, y: 1 }] },
  });
});

test('distinguishes a crate leaving a goal from one sliding between goals', () => {
  const board = rowsText('#######', '#@*.  #', '# $   #', '#     #', '#######');
  const between = replayOf(board, 'rlddru');
  expect(between.frame(1).push).toEqual({
    from: 'C2',
    to: 'D2',
    leftGoal: true,
    reachedGoal: true,
  });
  const separated = rowsText(
    '#######',
    '#@* . #',
    '# $   #',
    '#     #',
    '#######'
  );
  const off = replayOf(separated, 'rrllddru');
  expect(off.frame(1).push).toMatchObject({
    leftGoal: true,
    reachedGoal: false,
  });
  expect(off.frame(2).push).toMatchObject({
    leftGoal: false,
    reachedGoal: true,
  });
});

test('walking after a solve retains the final push and the saved move count', () => {
  const replay = replayOf(lane, moves + 'l');
  expect(replay.frame(9)).toMatchObject({
    moves: 9,
    pushes: 3,
    previousPush: 8,
    nextPush: undefined,
    push: undefined,
  });
});

test('a long detour validates every action even after a successful replay', () => {
  const actions = ('rl'.repeat(20) + 'rrrr').split('');
  const saved = savedState(lane, actions.join(''));
  const replay = present(sokobanReplay(lane, saved, actions), 'long replay');
  expect(replay.directions).toHaveLength(actions.length);
  actions[38] = 'u';
  expect(replay.directions[38]).toBe('right');
  expect(sokobanReplay(lane, saved, actions)).toBeNull();
});

test('rejects missing, malformed, blocked, unsolved and mismatched records', () => {
  const saved = savedState(lane, moves);
  const actions = moves.split('');
  expect(sokobanReplay(lane, saved, undefined)).toBeNull();
  expect(sokobanReplay(lane, saved, [])).toBeNull();
  expect(sokobanReplay('bad', saved, actions)).toBeNull();
  expect(sokobanReplay(lane, 'bad', actions)).toBeNull();
  expect(sokobanReplay(lane, saved, 'xlrrlrrr'.split(''))).toBeNull();
  expect(sokobanReplay(lane, saved, 'ulrrlrrr'.split(''))).toBeNull();
  expect(sokobanReplay(lane, saved, 'rrrr'.split(''))).toBeNull();
  expect(
    sokobanReplay(lane, savedState(lane, 'rr'), 'rr'.split(''))
  ).toBeNull();
  expect(sokobanReplay(lane, savedState(lane, 'rrrrllll'), actions)).toBeNull();
  expect(
    sokobanReplay(lane, saved.replace('"pushes":3', '"pushes":2'), actions)
  ).toBeNull();
});
