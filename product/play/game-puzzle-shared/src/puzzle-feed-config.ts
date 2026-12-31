import { resolveProfilePuzzleRating } from './pool-ratings';
import { DEFAULT_PUZZLE_RATING_STATE, PUZZLE_RATING_LIMITS } from './rating';

export const PUZZLE_FEED_AUTO_OFFSET = {
  min: -400,
  max: 400,
  step: 50,
} as const;

const PUZZLE_FEED_MODES = ['auto', 'custom'] as const;

export type PuzzleFeedMode = (typeof PUZZLE_FEED_MODES)[number];

const PUZZLE_FEED_HISTORY_FILTERS = [
  'any',
  'neverSeen',
  'seen',
  'failed',
] as const;

export type PuzzleFeedHistoryFilter =
  (typeof PUZZLE_FEED_HISTORY_FILTERS)[number];

const PUZZLE_AUTO_ADVANCE = ['off', 'after1s', 'immediate'] as const;

export type PuzzleAutoAdvance = (typeof PUZZLE_AUTO_ADVANCE)[number];

export function puzzleAutoAdvanceDelayMs(
  setting: PuzzleAutoAdvance
): number | null {
  if (setting === 'after1s') return 1000;
  if (setting === 'immediate') return 0;
  return null;
}

function readAutoAdvance(value: unknown): PuzzleAutoAdvance {
  return value === 'after1s' || value === 'immediate' ? value : 'off';
}

const KEY_PATTERN = /^[A-Za-z0-9]{1,32}$/;

function readMoveNotation(value: unknown): string {
  return typeof value === 'string' && KEY_PATTERN.test(value) ? value : '';
}

export type PuzzleFeedConfig = {
  readonly mode: PuzzleFeedMode;
  readonly customRating: number;
  readonly autoOffset: number;
  readonly themes: readonly string[];
  readonly historyFilter: PuzzleFeedHistoryFilter;
  readonly autoAdvance: PuzzleAutoAdvance;
  readonly notation: string;
};

export const DEFAULT_PUZZLE_FEED_CONFIG: PuzzleFeedConfig = {
  mode: 'auto',
  customRating: DEFAULT_PUZZLE_RATING_STATE.rating,
  autoOffset: 0,
  themes: [],
  historyFilter: 'neverSeen',
  autoAdvance: 'off',
  notation: '',
};

export function clampPuzzleFeedRating(rating: number): number {
  if (!Number.isFinite(rating)) return DEFAULT_PUZZLE_RATING_STATE.rating;
  return Math.min(
    PUZZLE_RATING_LIMITS.max,
    Math.max(PUZZLE_RATING_LIMITS.min, Math.round(rating))
  );
}

export function clampPuzzleFeedAutoOffset(offset: number): number {
  if (!Number.isFinite(offset)) return 0;
  return Math.min(
    PUZZLE_FEED_AUTO_OFFSET.max,
    Math.max(PUZZLE_FEED_AUTO_OFFSET.min, Math.round(offset))
  );
}

function readFeedThemes(value: unknown): readonly string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (
      typeof item !== 'string' ||
      !(KEY_PATTERN.test(item) || /^tag:[A-Za-z0-9_-]{1,48}$/.test(item))
    )
      continue;
    if (seen.has(item)) continue;
    seen.add(item);
    out.push(item);
  }
  return out;
}

function readHistoryFilter(value: unknown): PuzzleFeedHistoryFilter {
  return isHistoryFilter(value) ? value : 'neverSeen';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object';
}

function isFeedMode(value: unknown): value is PuzzleFeedMode {
  return PUZZLE_FEED_MODES.some((mode) => mode === value);
}

function isHistoryFilter(value: unknown): value is PuzzleFeedHistoryFilter {
  return PUZZLE_FEED_HISTORY_FILTERS.some((filter) => filter === value);
}

function readOptionalAutoOffset(rawOffset: unknown): number | undefined {
  if (rawOffset === undefined) return 0;
  if (typeof rawOffset !== 'number' || !Number.isFinite(rawOffset)) {
    return undefined;
  }
  return clampPuzzleFeedAutoOffset(rawOffset);
}

function isOptionalThemeList(value: unknown): boolean {
  return value === undefined || Array.isArray(value);
}

function isOptionalHistoryFilter(value: unknown): boolean {
  return value === undefined || isHistoryFilter(value);
}

export function readPuzzleFeedConfig(
  value: unknown
): PuzzleFeedConfig | undefined {
  if (!isRecord(value)) return undefined;
  const mode = value['mode'];
  const customRating = value['customRating'];
  if (!isFeedMode(mode)) return undefined;
  if (typeof customRating !== 'number' || !Number.isFinite(customRating)) {
    return undefined;
  }
  const autoOffset = readOptionalAutoOffset(value['autoOffset']);
  if (autoOffset === undefined) return undefined;
  if (
    !isOptionalThemeList(value['themes']) ||
    !isOptionalHistoryFilter(value['historyFilter'])
  ) {
    return undefined;
  }
  return {
    mode,
    customRating,
    autoOffset,
    themes: readFeedThemes(value['themes']),
    historyFilter: readHistoryFilter(value['historyFilter']),
    autoAdvance: readAutoAdvance(value['autoAdvance']),
    notation: readMoveNotation(value['notation']),
  };
}

export function resolveEffectivePuzzleRating(args: {
  readonly config: PuzzleFeedConfig;
  readonly profileRating: number;
}): number {
  if (args.config.mode === 'custom') {
    return clampPuzzleFeedRating(args.config.customRating);
  }
  const base = resolveProfilePuzzleRating(args.profileRating);
  return clampPuzzleFeedRating(
    base + clampPuzzleFeedAutoOffset(args.config.autoOffset)
  );
}

export function encodePuzzleFeedConfig(config: PuzzleFeedConfig): string {
  return JSON.stringify({
    mode: config.mode,
    customRating: config.customRating,
    autoOffset: config.autoOffset,
    themes: [...config.themes],
    historyFilter: config.historyFilter,
    autoAdvance: config.autoAdvance,
    notation: config.notation,
  });
}

export function decodePuzzleFeedConfig(
  text: string
): PuzzleFeedConfig | undefined {
  try {
    return readPuzzleFeedConfig(JSON.parse(text));
  } catch {
    return undefined;
  }
}

export function puzzleFeedSelectionKey(config: PuzzleFeedConfig): string {
  return encodePuzzleFeedConfig({
    ...config,
    autoAdvance: DEFAULT_PUZZLE_FEED_CONFIG.autoAdvance,
    notation: DEFAULT_PUZZLE_FEED_CONFIG.notation,
  });
}
