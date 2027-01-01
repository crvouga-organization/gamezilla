import { expect, test } from 'bun:test';
import type { TableCue } from '@platform/turn-game-shared/game-cue';
import { sokobanGameClient } from '@product/sokoban-client/sokoban-game-client';
import { sokobanPuzzlePacks } from '@product/sokoban-shared/sokoban-puzzle-packs';
import { sokobanStarterPack } from '@product/sokoban-shared/sokoban-starter-pack';

const SOKOBAN_TABLE_CUES: readonly TableCue[] = ['move', 'push', 'crate-home'];

function cuesOfWitness(
  definition: string,
  witness: readonly string[]
): readonly (readonly TableCue[])[] {
  const cues = sokobanGameClient.puzzlePacks?.cues;
  if (typeof cues !== 'function')
    throw new Error('Sokoban declares its cues as a function');
  const { rules } = sokobanPuzzlePacks;
  const initial = rules.initial(definition);
  if (!initial.accepted) throw new Error('A starter puzzle must be readable');
  let state = initial.state;
  return witness.map((action) => {
    const next = rules.apply(definition, state, action);
    if (!next.accepted) throw new Error(`A starter witness move: ${action}`);
    const made = cues({
      before: state,
      after: next.state,
      action,
      mover: 'viewer',
      definition,
    });
    state = next.state;
    return made;
  });
}

test('every move of every starter puzzle sounds exactly one of the sokoban cues', () => {
  for (const puzzle of sokobanStarterPack.puzzles)
    for (const made of cuesOfWitness(puzzle.definition, puzzle.witness)) {
      expect(made).toHaveLength(1);
      expect(SOKOBAN_TABLE_CUES).toEqual(expect.arrayContaining(made));
    }
});

test('the move that solves a starter puzzle brings its last crate home', () => {
  for (const puzzle of sokobanStarterPack.puzzles)
    expect(cuesOfWitness(puzzle.definition, puzzle.witness).at(-1)).toEqual([
      'crate-home',
    ]);
});

test('requested hints describe the next push from the worker’s side, then where the crate landed', () => {
  const puzzle = sokobanStarterPack.puzzles[1];
  if (!puzzle) throw new Error('No corner puzzle');
  const { definition } = puzzle;
  const { rules } = sokobanPuzzlePacks;
  const explain = sokobanGameClient.puzzlePacks?.frame.explainHint;
  const start = rules.initial(definition);
  if (!start.accepted || !explain) throw new Error('No starting guidance');
  let before = start.state;
  const ask = () => {
    const action = sokobanPuzzlePacks.hint?.(definition, before);
    if (!action) throw new Error('No hint');
    const next = rules.apply(definition, before, action);
    if (!next.accepted) throw new Error('Hint refused');
    const message = explain({ definition, before, action, after: next.state });
    before = next.state;
    return message;
  };
  expect(ask()).toBe('You’re in position. Push down from C3 to C4.');
  expect(ask()).toBe('Crate pushed to C4. You’re now at C3.');
  expect(ask()).toBe('Move to B4, then push right from C4.');
  expect(ask()).toBe('You’re in position. Push right from C4 to D4.');
  expect(ask()).toBe('Crate pushed to D4. You’re now at C4.');
  expect(ask()).toBe('Crate pushed to E4. You’re now at D4.');
  expect(ask()).toBe('The crate is on the goal at F4.');
  expect(
    explain({ definition, before: start.state, action: 'l', after: before })
  ).toBeNull();
  expect(
    explain({ definition, before: start.state, action: 'r', after: before })
  ).toBeNull();
});
