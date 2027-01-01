import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { validateSokobanDefinition } from '@product/sokoban-shared/sokoban-definition';
import {
  initialSokobanPosition,
  sokobanGuide,
} from '@product/sokoban-shared/sokoban-position';
import {
  sokobanHint,
  sokobanPuzzlePacks,
} from '@product/sokoban-shared/sokoban-puzzle-packs';
import { sokobanStarterPack } from '@product/sokoban-shared/sokoban-starter-pack';

const { rules } = sokobanPuzzlePacks;

function boardFor(definition: string) {
  const checked = validateSokobanDefinition(definition);
  if (!checked.valid) throw new Error('Invalid warehouse');
  const board = checked.value;
  const initial = initialSokobanPosition(board);
  if (!initial.valid) throw new Error('No initial state');
  return { board, position: initial.value };
}

function after(definition: string, moves: string) {
  const initial = rules.initial(definition);
  if (!initial.accepted) throw new Error('Puzzle cannot start');
  let state = initial.state;
  for (const move of moves) {
    const next = rules.apply(definition, state, move);
    if (!next.accepted) throw new Error('Illegal detour');
    state = next.state;
  }
  return state;
}

test('the worker can detour and still reach the intended push around a corner', () => {
  const puzzle = present(sokobanStarterPack.puzzles[1], 'Corner lesson');
  const { definition, witness } = puzzle;
  const { board, position } = boardFor(definition);
  const guide = present(
    sokobanGuide(board, position, witness),
    'Starter guide'
  );
  const detour = { ...position, worker: { x: 1, y: 3 }, moves: 2 };
  const step = present(guide(detour), 'Detour can reach the push');
  expect(step).toEqual({
    action: 'u',
    walk: 3,
    stand: { x: 2, y: 1 },
    from: { x: 2, y: 2 },
    to: { x: 2, y: 3 },
    onGoal: false,
  });
  expect(sokobanHint(definition, after(definition, 'dd'))).toEqual(step);
  expect(sokobanHint(definition, after(definition, 'dduur'))).toEqual({
    ...step,
    walk: 0,
    action: 'd',
  });
});

test('a different push gets its own route and tells the player when the crate will land on a goal', () => {
  const { definition } = present(
    sokobanStarterPack.puzzles[1],
    'Corner lesson'
  );
  const hint = (moves: string) =>
    sokobanHint(definition, after(definition, moves));
  expect(hint('rd')).toEqual({
    action: 'l',
    walk: 2,
    stand: { x: 1, y: 3 },
    from: { x: 2, y: 3 },
    to: { x: 3, y: 3 },
    onGoal: false,
  });
  expect(hint('rdldrr')).toEqual({
    action: 'r',
    walk: 0,
    stand: { x: 3, y: 3 },
    from: { x: 4, y: 3 },
    to: { x: 5, y: 3 },
    onGoal: true,
  });
  expect(hint('rdldrrr')).toBeNull();
});

test('a worker cut off by crates cannot follow the push from the wrong side', () => {
  const { board, position } = boardFor(
    JSON.stringify({ format: 1, rows: ['#######', '#@ $ .#', '#######'] })
  );
  const guide = present(
    sokobanGuide(board, position, 'rrr'),
    'Corridor solution'
  );
  expect(guide({ ...position, worker: { x: 4, y: 1 } })).toBeNull();
  expect(guide({ ...position, crates: [{ x: 2, y: 1 }] })).toBeNull();
  expect(sokobanGuide(board, position, 'rr')).toBeNull();
  expect(sokobanGuide(board, position, 'ru')).toBeNull();
  expect(sokobanGuide(board, position, 'x')).toBeNull();
});
