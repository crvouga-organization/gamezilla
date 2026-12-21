import { createAttrNamespace } from '@pkgs/attribute-shared-ts/attribute';
import { compareCodeUnit } from './code-unit-order';

export const CHESS_PUZZLE_ENTITY_TYPE = 'chess.puzzle';

function readString(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

function readTrimmedNullableString(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t.length > 0 ? t : null;
}

function readInteger(v: unknown): number {
  const n = typeof v === 'string' && /^-?\d+$/.test(v.trim()) ? Number(v) : v;
  return typeof n === 'number' && Number.isSafeInteger(n) ? n : 0;
}

function readNonNegativeInteger(v: unknown): number {
  return Math.max(0, readInteger(v));
}

function readPopularity(v: unknown): number {
  const n = readInteger(v);
  return Math.abs(n) <= 100 ? n : 0;
}

function readStringArray(v: unknown): string[] {
  if (Array.isArray(v)) {
    const out = v
      .filter((x): x is string => typeof x === 'string')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    return [...new Set(out)].sort(compareCodeUnit);
  }
  if (typeof v !== 'string') return [];
  const parts = v
    .split(/\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  return [...new Set(parts)].sort(compareCodeUnit);
}

const chessPuzzleNs = createAttrNamespace('chess', 'puzzle');

export const ChessPuzzleAttr = {
  id: chessPuzzleNs.text('id', readString).indexed({ unique: true }),
  fen: chessPuzzleNs.text('fen', readString),
  moves: chessPuzzleNs.text('moves', readString),
  rating: chessPuzzleNs.integer('rating', readNonNegativeInteger).indexed({
    sortable: true,
  }),
  ratingDeviation: chessPuzzleNs.integer(
    'rating-deviation',
    readNonNegativeInteger
  ),
  popularity: chessPuzzleNs.integer('popularity', readPopularity).indexed({
    sortable: true,
  }),
  nbPlays: chessPuzzleNs.integer('nb-plays', readNonNegativeInteger),
  themes: chessPuzzleNs.array('themes', readStringArray),
  gameUrl: chessPuzzleNs.urlOrNull('game-url', readTrimmedNullableString),
  openingTags: chessPuzzleNs.array('opening-tags', readStringArray),
} as const;
