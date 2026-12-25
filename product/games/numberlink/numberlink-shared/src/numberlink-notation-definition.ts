import { present } from '@pkgs/assert-root-shared-ts/present';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import {
  type NotationPair,
  type NumberlinkNotation,
  PAIR_LETTERS,
} from './numberlink-notation';
import type { NumberlinkRecord } from './numberlink-notation-records';
import {
  type Cell,
  type NumberlinkDefinition,
  PAIR_COLORS,
  type Validation,
} from './numberlink-types';

const MECHANICS: Readonly<Record<NumberlinkRecord['kind'], string>> = {
  hex: 'hexagons',
  wrap: 'wrap-around edges',
  holes: 'holes',
  walls: 'walls',
  bridge: 'bridges',
  lock: 'color waypoints',
  gate: 'one-way gates',
  cover: 'endpoint-only coverage',
  item: 'items to collect',
  players: 'more than one player',
  teleport: 'teleporters',
  unknown: 'a rule',
};

function terrainOf(records: readonly NumberlinkRecord[]) {
  const terrain: Partial<NumberlinkDefinition> = {};
  for (const record of records) {
    if (record.kind === 'hex') Object.assign(terrain, { hex: true });
    if (record.kind === 'wrap') Object.assign(terrain, { wrap: record.value });
    if (record.kind === 'holes')
      Object.assign(terrain, { holes: record.cells });
    if (record.kind === 'bridge')
      Object.assign(terrain, { bridges: record.cells });
    if (record.kind === 'lock') Object.assign(terrain, { locks: record.locks });
    if (record.kind === 'gate') Object.assign(terrain, { gates: record.gates });
    if (record.kind === 'teleport')
      Object.assign(terrain, { portals: record.links });
    if (record.kind === 'walls')
      Object.assign(terrain, { walls: record.links });
  }
  return terrain;
}

function terrainRecords(
  board: NumberlinkDefinition,
  letterByPairId: ReadonlyMap<string, string>
): NumberlinkRecord[] {
  const records: NumberlinkRecord[] = [];
  if (board.bridges?.length)
    records.push({ kind: 'bridge', cells: board.bridges });
  if (board.coverage === 'pairs')
    records.push({ kind: 'cover', value: 'pairs' });
  if (board.gates?.length) records.push({ kind: 'gate', gates: board.gates });
  if (board.hex) records.push({ kind: 'hex' });
  if (board.holes?.length) records.push({ kind: 'holes', cells: board.holes });
  if (board.locks?.length)
    records.push({
      kind: 'lock',
      locks: board.locks.map((lock) => ({
        cell: lock.cell,
        pairId: letterByPairId.get(lock.pairId) ?? lock.pairId,
      })),
    });
  if (board.portals?.length)
    records.push({ kind: 'teleport', links: board.portals });
  if (board.walls?.length) records.push({ kind: 'walls', links: board.walls });
  if (board.wrap) records.push({ kind: 'wrap', value: board.wrap });
  return records;
}

export function definitionOfNotation(
  notation: NumberlinkNotation
): Validation<NumberlinkDefinition> {
  const unplayable = notation.records.find(
    (record) =>
      record.kind === 'item' ||
      record.kind === 'players' ||
      record.kind === 'unknown'
  );
  if (unplayable !== undefined)
    return {
      valid: false,
      issues: [
        {
          code: 'unsupported_mechanic',
          message: `This puzzle uses ${MECHANICS[unplayable.kind]}${unplayable.kind === 'unknown' ? ` (${unplayable.tag})` : ''}, which this version of Numberlink cannot play. Update the app or choose another puzzle.`,
        },
      ],
    };
  return {
    valid: true,
    value: {
      format: 1,
      ...terrainOf(notation.records),
      width: notation.width,
      height: notation.height,
      coverage: notation.records.some((record) => record.kind === 'cover')
        ? 'pairs'
        : 'all',
      pairs: notation.pairs.map((pair, index) => {
        assert.positiveInteger(
          PAIR_COLORS.length,
          'pair colors palette must be non-empty'
        );
        return {
          id: pair.letter,
          label: String(index + 1),
          color: present(
            PAIR_COLORS[index % PAIR_COLORS.length],
            'PAIR_COLORS[index % PAIR_COLORS.length]'
          ),
          endpoints: [pair.endpoints[0], pair.endpoints[1]],
        };
      }),
    },
  };
}

function readingOrder(a: Cell, b: Cell): number {
  return a.y - b.y || a.x - b.x;
}

export function notationOfDefinition(
  definition: NumberlinkDefinition
): Validation<NumberlinkNotation> {
  if (definition.pairs.length > PAIR_LETTERS.length)
    return {
      valid: false,
      issues: [
        {
          code: 'notation_pairs',
          message: `Notation names at most ${PAIR_LETTERS.length} pairs.`,
        },
      ],
    };
  const ordered = definition.pairs
    .map((pair) => ({
      id: pair.id,
      ends: [...pair.endpoints].sort(readingOrder),
    }))
    .sort((a, b) =>
      readingOrder(present(a.ends[0], 'a[0]'), present(b.ends[0], 'b[0]'))
    );
  const letterByPairId = new Map<string, string>();
  const pairs: NotationPair[] = ordered.map(({ id, ends }, index) => {
    const letter = present(PAIR_LETTERS[index], 'PAIR_LETTERS[index]');
    letterByPairId.set(id, letter);
    return {
      letter,
      endpoints: [present(ends[0], 'ends[0]'), present(ends[1], 'ends[1]')],
    };
  });
  return {
    valid: true,
    value: {
      width: definition.width,
      height: definition.height,
      pairs,
      records: terrainRecords(definition, letterByPairId),
    },
  };
}
