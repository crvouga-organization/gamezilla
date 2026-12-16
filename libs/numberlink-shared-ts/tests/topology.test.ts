import { expect, test } from 'bun:test';
import {
  numberlinkCatalogPacks,
  numberlinkImportedPacks,
} from '@libs/numberlink-shared-ts/numberlink-catalog';
import { crossroads } from '@libs/numberlink-shared-ts/numberlink-crossroads';
import { decodeNumberlinkDefinition } from '@libs/numberlink-shared-ts/numberlink-definition';
import { analyzeNumberlinkTopology } from '@libs/numberlink-shared-ts/numberlink-path-validation';
import { numberlinkPuzzleContent } from '@libs/numberlink-shared-ts/numberlink-puzzle-content';
import { decodeNumberlinkState } from '@libs/numberlink-shared-ts/numberlink-state';
import type { NumberlinkDefinition } from '@libs/numberlink-shared-ts/numberlink-types';

const FOUR_BY_FOUR: NumberlinkDefinition = {
  format: 1,
  width: 4,
  height: 4,
  coverage: 'all',
  pairs: [
    {
      id: 'A',
      label: '1',
      color: 'red',
      endpoints: [
        { x: 0, y: 1 },
        { x: 3, y: 1 },
      ],
    },
    {
      id: 'B',
      label: '2',
      color: 'blue',
      endpoints: [
        { x: 0, y: 3 },
        { x: 3, y: 3 },
      ],
    },
  ],
};

function assertCleanWitnessProgression(
  definition: string,
  witness: readonly string[]
): void {
  const board = decodeNumberlinkDefinition(definition);
  if (!board.valid) throw new Error('Expected valid shipped puzzle');
  let state = '{"paths":[]}';
  for (const action of witness) {
    const next = numberlinkPuzzleContent.rules.apply(definition, state, action);
    if (!next.accepted) throw new Error('Witness action refused');
    state = next.state;
    const decoded = decodeNumberlinkState(board.value, state);
    if (!decoded.valid) throw new Error('Witness state invalid');
    expect(analyzeNumberlinkTopology(board.value, decoded.value)).toEqual({
      deadEndCells: [],
      unreachableCells: [],
      blockedPairIds: [],
    });
  }
}

test('flags unreachable pockets and blocked pairs without blocking valid states', () => {
  expect(analyzeNumberlinkTopology(FOUR_BY_FOUR, { paths: [] })).toEqual({
    deadEndCells: [],
    unreachableCells: [],
    blockedPairIds: [],
  });
  const trapping = analyzeNumberlinkTopology(FOUR_BY_FOUR, {
    paths: [
      {
        pairId: 'A',
        cells: [
          { x: 0, y: 1 },
          { x: 0, y: 2 },
          { x: 1, y: 2 },
          { x: 2, y: 2 },
          { x: 3, y: 2 },
          { x: 3, y: 1 },
        ],
      },
    ],
  });
  expect(trapping.unreachableCells).toEqual([0, 1, 2, 3, 5, 6]);
  expect(trapping.blockedPairIds).toEqual([]);
  const pairBlocking = analyzeNumberlinkTopology(FOUR_BY_FOUR, {
    paths: [
      {
        pairId: 'A',
        cells: [
          { x: 0, y: 1 },
          { x: 1, y: 1 },
          { x: 1, y: 2 },
          { x: 1, y: 3 },
        ],
      },
    ],
  });
  expect(pairBlocking.blockedPairIds).toEqual(['B']);
});

test('detects single degree-1 corner dead end when corner is open beside drawn path', () => {
  const board: NumberlinkDefinition = {
    format: 1,
    width: 3,
    height: 3,
    coverage: 'all',
    pairs: [
      {
        id: 'A',
        label: '1',
        color: 'red',
        endpoints: [
          { x: 1, y: 0 },
          { x: 2, y: 2 },
        ],
      },
      {
        id: 'B',
        label: '2',
        color: 'blue',
        endpoints: [
          { x: 0, y: 2 },
          { x: 2, y: 0 },
        ],
      },
    ],
  };
  const report = analyzeNumberlinkTopology(board, {
    paths: [
      {
        pairId: 'A',
        cells: [
          { x: 1, y: 0 },
          { x: 1, y: 1 },
          { x: 0, y: 1 },
        ],
      },
    ],
  });
  expect(report.deadEndCells).toEqual([0]);
});

test('does not flag coverage=pairs boards for open cells', () => {
  const report = analyzeNumberlinkTopology(
    { ...FOUR_BY_FOUR, coverage: 'pairs' },
    {
      paths: [
        {
          pairId: 'A',
          cells: [
            { x: 0, y: 1 },
            { x: 0, y: 2 },
            { x: 1, y: 2 },
            { x: 2, y: 2 },
            { x: 3, y: 2 },
            { x: 3, y: 1 },
          ],
        },
      ],
    }
  );
  expect(report).toEqual({
    deadEndCells: [],
    unreachableCells: [],
    blockedPairIds: [],
  });
});

test('reports zero false positives across shipped initial boards and crossroads progressions', () => {
  const sample = [
    ...crossroads.puzzles,
    ...numberlinkCatalogPacks.flatMap((pack) => pack.puzzles.slice(0, 2)),
    ...numberlinkImportedPacks.flatMap((pack) => pack.puzzles.slice(0, 2)),
  ];
  for (const puzzle of sample) {
    const board = decodeNumberlinkDefinition(puzzle.definition);
    if (!board.valid) throw new Error(puzzle.id);
    expect(analyzeNumberlinkTopology(board.value, { paths: [] })).toEqual({
      deadEndCells: [],
      unreachableCells: [],
      blockedPairIds: [],
    });
  }
  for (const puzzle of crossroads.puzzles)
    assertCleanWitnessProgression(puzzle.definition, puzzle.witness);
});

test('bundled witnesses cover catalog and imported packs for stepwise hints', () => {
  const packs = [...numberlinkCatalogPacks, ...numberlinkImportedPacks];
  for (const pack of packs.slice(0, 4)) {
    const puzzle = pack.puzzles[0];
    if (!puzzle) continue;
    const initial = numberlinkPuzzleContent.rules.initial(puzzle.definition);
    if (!initial.accepted) throw new Error(puzzle.id);
    const firstHint = numberlinkPuzzleContent.hint?.(
      puzzle.definition,
      initial.state
    );
    expect(firstHint).not.toBeNull();
    const firstApplied = numberlinkPuzzleContent.rules.apply(
      puzzle.definition,
      initial.state,
      firstHint ?? ''
    );
    expect(firstApplied.accepted).toBe(true);
  }
});
