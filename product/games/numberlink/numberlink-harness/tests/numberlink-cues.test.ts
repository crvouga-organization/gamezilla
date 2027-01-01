import { expect, test } from 'bun:test';
import { numberlinkGameClient } from '@product/numberlink-client/numberlink-game-client';
import { encodeNumberlinkDefinition } from '@product/numberlink-shared/numberlink-definition';
import { numberlinkPuzzlePacks } from '@product/numberlink-shared/numberlink-puzzle-packs';
import { numberlinkSeedPacks } from '@product/numberlink-shared/numberlink-seed-packs';
import type { NumberlinkDefinition } from '@product/numberlink-shared/numberlink-types';

const NUMBERLINK_TABLE_CUES: readonly string[] = ['pair-connected', 'path-cut'];

function cuesOfWitness(
  definition: string,
  witness: readonly string[]
): readonly (readonly string[])[] {
  const cues = numberlinkGameClient.puzzlePacks?.cues;
  if (typeof cues !== 'function')
    throw new Error('Numberlink declares its cues as a function');
  const { rules } = numberlinkPuzzlePacks;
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

test('every stroke of a shipped puzzle sounds only numberlink cues', () => {
  for (const pack of FIRST_PACK)
    for (const puzzle of pack.puzzles.slice(0, 6))
      for (const made of cuesOfWitness(puzzle.definition, puzzle.witness))
        expect(NUMBERLINK_TABLE_CUES).toEqual(expect.arrayContaining(made));
});

test('the solving stroke leaves feedback to the puzzle completion cue', () => {
  for (const pack of FIRST_PACK)
    for (const puzzle of pack.puzzles.slice(0, 6))
      expect(cuesOfWitness(puzzle.definition, puzzle.witness).at(-1)).toEqual(
        []
      );
});

test('Numberlink preloads its board assets and co-locates NumberlinkReview with NumberlinkPlayer', async () => {
  await numberlinkGameClient.preloadMenu();
  const playerModule = await import(
    '@product/numberlink-client/numberlink-player'
  );
  expect(typeof playerModule.NumberlinkPlayer).toBe('function');
  expect(typeof playerModule.NumberlinkReview).toBe('function');
  expect(numberlinkGameClient.puzzlePacks?.Support).toBeDefined();
});

const rows: NumberlinkDefinition = {
  format: 1,
  width: 3,
  height: 2,
  coverage: 'all',
  pairs: [
    {
      id: 'first',
      label: '1',
      color: 'red',
      endpoints: [
        { x: 0, y: 0 },
        { x: 2, y: 0 },
      ],
    },
    {
      id: 'second',
      label: '2',
      color: 'blue',
      endpoints: [
        { x: 0, y: 1 },
        { x: 2, y: 1 },
      ],
    },
  ],
};

function explainDrawnHint(
  drawn?: string,
  board: NumberlinkDefinition | string = rows
) {
  const explain = numberlinkGameClient.puzzlePacks?.frame.explainHint;
  const { rules, hint } = numberlinkPuzzlePacks;
  const definition =
    typeof board === 'string' ? board : encodeNumberlinkDefinition(board);
  const start = rules.initial(definition);
  if (!start.accepted || !explain) throw new Error('No starting guidance');
  const prior = drawn ? rules.apply(definition, start.state, drawn) : start;
  if (!prior.accepted) throw new Error('Prior stroke invalid');
  const before = prior.state;
  const action = hint?.(definition, before);
  if (!action) throw new Error('No path hint');
  const next = rules.apply(definition, before, action);
  if (!next.accepted) throw new Error('Path hint invalid');
  const arg = { definition, before, action, after: next.state };
  expect(explain({ ...arg, action: '{}' })).toBeNull();
  expect(explain({ ...arg, after: before })).toBeNull();
  return explain(arg);
}

test('a path hint teaches a lock or names the squares it joined', () => {
  expect(explainDrawnHint()).toBe('Pair 1 connects A1 to C1.');
  expect(
    explainDrawnHint(undefined, 'NL1:1A1/B1B/1A1;bridge=B2;holes=A1,C1,A3,C3')
  ).toBe(
    'Pair 1 goes straight through the bridge at B2. Lines can cross there without joining.'
  );
  expect(
    explainDrawnHint(undefined, {
      ...rows,
      locks: [{ cell: { x: 1, y: 0 }, pairId: 'first' }],
    })
  ).toBe('B1 is reserved for pair 1. The line goes through it.');
});

test('a reverse stroke that fits is continued, a blocking stroke is explained', () => {
  expect(
    explainDrawnHint(
      JSON.stringify({
        pairId: 'first',
        cells: [
          { x: 2, y: 0 },
          { x: 1, y: 0 },
        ],
      })
    )
  ).toBe('Your line for pair 1 continued to A1.');
  expect(
    explainDrawnHint(
      JSON.stringify({
        pairId: 'second',
        cells: [
          { x: 0, y: 1 },
          { x: 1, y: 1 },
          { x: 1, y: 0 },
        ],
      })
    )
  ).toBe('Pair 1 cut the line for pair 2. Draw around it.');
});
