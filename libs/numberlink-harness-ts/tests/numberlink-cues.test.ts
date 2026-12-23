import { expect, test } from 'bun:test';
import { numberlinkGameClient } from '@libs/numberlink-client-ts/numberlink-game-client';
import { numberlinkPuzzleContent } from '@libs/numberlink-shared-ts/numberlink-puzzle-content';
import { numberlinkSeedPacks } from '@libs/numberlink-shared-ts/numberlink-seed-packs';

const NUMBERLINK_TABLE_CUES: readonly string[] = ['pair-connected', 'path-cut'];

function cuesOfWitness(
  definition: string,
  witness: readonly string[]
): readonly (readonly string[])[] {
  const cues = numberlinkGameClient.puzzleContent.cues;
  if (typeof cues !== 'function')
    throw new Error('Numberlink declares its cues as a function');
  const { rules } = numberlinkPuzzleContent;
  const initial = rules.initial(definition);
  if (!initial.accepted) throw new Error('A shipped puzzle must be readable');
  let state = initial.state;
  return witness.map((action) => {
    const next = rules.apply(definition, state, action);
    if (!next.accepted) throw new Error(`A shipped witness stroke: ${action}`);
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

const FIRST_PACK = numberlinkSeedPacks.slice(0, 1);

function assertPuzzleCues(definition: string, witness: readonly string[]) {
  for (const made of cuesOfWitness(definition, witness))
    for (const cue of made) expect(NUMBERLINK_TABLE_CUES).toContain(cue);
}

test('every stroke of a shipped puzzle sounds only numberlink cues', () => {
  for (const pack of FIRST_PACK)
    for (const puzzle of pack.puzzles.slice(0, 6))
      assertPuzzleCues(puzzle.definition, puzzle.witness);
});

test('the solving stroke leaves feedback to the puzzle completion cue', () => {
  for (const pack of FIRST_PACK)
    for (const puzzle of pack.puzzles.slice(0, 6))
      expect(cuesOfWitness(puzzle.definition, puzzle.witness).at(-1)).toEqual(
        []
      );
});
