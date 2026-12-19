import { expect, test } from 'bun:test';
import { validateSokobanDefinition } from '@libs/sokoban-shared-ts/sokoban-definition';
import { sokobanPuzzleContent } from '@libs/sokoban-shared-ts/sokoban-puzzle-content';
import { sokobanSeedPacks } from '@libs/sokoban-shared-ts/sokoban-seed-packs';
import {
  shippedSokobanParMoves,
  sokobanDefinitionKey,
  solveSokobanOptimalMoves,
} from '@libs/sokoban-shared-ts/sokoban-solver';
import { present } from '@pkgs/assert-root-shared-ts/present';

function playMoves(definition: string, moves: string): string {
  const start = sokobanPuzzleContent.rules.initial(definition);
  if (!start.accepted) throw new Error('Invalid starting position');
  let state = start.state;
  for (const move of moves) {
    const next = sokobanPuzzleContent.rules.apply(definition, state, move);
    if (!next.accepted) throw new Error(`Move ${move} refused`);
    state = next.state;
  }
  return state;
}

test('move-optimal solver finds exact minimum moves for classic and dock puzzles', () => {
  const receiving = present(
    sokobanSeedPacks.find((pack) => pack.id === 'sokoban-receiving'),
    'sokoban-receiving pack'
  );
  const dock48 = present(
    receiving.puzzles.find((puzzle) => puzzle.title === 'Dock 48'),
    'Dock 48'
  );
  const dock50 = present(
    receiving.puzzles.find((puzzle) => puzzle.title === 'Dock 50'),
    'Dock 50'
  );

  const parsed48 = validateSokobanDefinition(dock48.definition);
  const parsed50 = validateSokobanDefinition(dock50.definition);
  if (!parsed48.valid || !parsed50.valid)
    throw new Error('Expected valid Dock boards');

  expect(dock48.witness.length).toBe(23);
  expect(
    solveSokobanOptimalMoves(parsed48.value, { maxExpansions: 10_000 })
  ).toBe(13);
  expect(
    solveSokobanOptimalMoves(parsed50.value, { maxExpansions: 10_000 })
  ).toBe(16);
});

test('all 1,092 shipped Sokoban puzzles have unique keys and valid par moves', () => {
  const puzzles = sokobanSeedPacks.flatMap((pack) => pack.puzzles);
  expect(puzzles).toHaveLength(1092);
  const keys = new Set<string>();
  for (const puzzle of puzzles) {
    const key = sokobanDefinitionKey(puzzle.definition);
    expect(keys.has(key)).toBe(false);
    keys.add(key);
    const par = shippedSokobanParMoves(puzzle.definition);
    expect(par).not.toBeNull();
    expect(par).toBeGreaterThanOrEqual(1);
    expect(par).toBeLessThanOrEqual(puzzle.witness.length);
  }
});

test('moveTarget reports optimal moves vs played moves for Dock 50 and custom boards', () => {
  const receiving = present(
    sokobanSeedPacks.find((pack) => pack.id === 'sokoban-receiving'),
    'sokoban-receiving pack'
  );
  const dock50 = present(
    receiving.puzzles.find((puzzle) => puzzle.title === 'Dock 50'),
    'Dock 50'
  );
  const optimalSolve = playMoves(dock50.definition, dock50.witness.join(''));
  expect(
    sokobanPuzzleContent.rules.complete(dock50.definition, optimalSolve)
  ).toBe(true);
  expect(
    sokobanPuzzleContent.moveTarget?.(dock50.definition, optimalSolve)
  ).toEqual({
    moves: 16,
    optimalMoves: 16,
  });

  const excessiveSolve = playMoves(
    dock50.definition,
    `${'rl'.repeat(10)}${dock50.witness.join('')}`
  );
  expect(
    sokobanPuzzleContent.rules.complete(dock50.definition, excessiveSolve)
  ).toBe(true);
  expect(
    sokobanPuzzleContent.moveTarget?.(dock50.definition, excessiveSolve)
  ).toEqual({
    moves: 36,
    optimalMoves: 16,
  });

  const custom = JSON.stringify({
    format: 1,
    rows: ['#######', '#     #', '# $ . #', '#@$ . #', '#     #', '#######'],
  });
  const customSolved = playMoves(custom, 'rrllurr');
  expect(sokobanPuzzleContent.moveTarget?.(custom, customSolved)).toEqual({
    moves: 7,
    optimalMoves: 7,
  });
});

test('unsolvable boards return null for moveTarget and optimal moves', () => {
  const unsolvable = JSON.stringify({
    format: 1,
    rows: ['#####', '#$@.#', '#####'],
  });
  const parsed = validateSokobanDefinition(unsolvable);
  if (!parsed.valid) throw new Error('Expected valid syntax');
  expect(
    solveSokobanOptimalMoves(parsed.value, { maxExpansions: 1_000 })
  ).toBeNull();
  const start = sokobanPuzzleContent.rules.initial(unsolvable);
  if (!start.accepted) throw new Error('Expected valid initial state');
  expect(sokobanPuzzleContent.moveTarget?.(unsolvable, start.state)).toBeNull();
});
