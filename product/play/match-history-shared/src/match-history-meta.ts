import { assert } from '@platform/assert-shared/singleton';
import type { GameSide } from '@platform/turn-game-shared/game-rules';

export const MATCH_HISTORY_META_VERSION = 1;
export const DELETED_ACCOUNT_LABEL = 'Deleted account';

export const META_FLAG = {
  rated: 1 << 0,
  friendSpace: 1 << 1,
  clocksRounded: 1 << 2,
  erasedWhite: 1 << 3,
  erasedBlack: 1 << 4,
  erasedRed: 1 << 5,
  erasedBlue: 1 << 6,
  hasExtraSeats: 1 << 7,
  hasStandIn: 1 << 8,
  whiteProvisional: 1 << 9,
  blackProvisional: 1 << 10,
  winnerWhite: 1 << 11,
  winnerBlack: 1 << 12,
  winnerRed: 1 << 13,
  winnerBlue: 1 << 14,
  standInWhite: 1 << 15,
  standInBlack: 1 << 16,
  standInRed: 1 << 17,
  standInBlue: 1 << 18,
  chessBinary: 1 << 19,
  rewound: 1 << 20,
} as const;

const CODEC_VERSION_MASK = 0xfn;
const GAME_KIND_SHIFT = 4n;
const GAME_KIND_MASK = 0x1fn;
const TIME_CONTROL_SHIFT = 9n;
const TIME_CONTROL_MASK = 0x3ffn;
const OUTCOME_SHIFT = 19n;
const OUTCOME_MASK = 0x7n;
const REASON_SHIFT = 22n;
const REASON_MASK = 0x1fn;
const FLAGS_SHIFT = 27n;
const FLAGS_MASK = 0x1fffffn;

const MATCH_HISTORY_OUTCOMES = [
  'aborted',
  'white',
  'black',
  'red',
  'blue',
  'draw',
  'unscored',
] as const;

export type MatchHistoryOutcome = (typeof MATCH_HISTORY_OUTCOMES)[number];

const MATCH_HISTORY_GAME_KINDS = [
  'unknown',
  'chess',
  'chess960',
  'king-of-the-hill',
  'three-check',
  'quoridor',
  'quoridor-four',
  'hearts',
  'battleship',
  'connect-four',
  'word-tiles',
  'pong',
  'light-cycles',
  'numberlink',
  'sokoban',
  'custom',
  'quoridor-hill',
  'light-cycles-3',
  'light-cycles-4',
  'word-tiles-3',
  'word-tiles-4',
] as const;

export type MatchHistoryGameKind = (typeof MATCH_HISTORY_GAME_KINDS)[number];

const MATCH_HISTORY_REASONS = [
  'none',
  'checkmate',
  'resign',
  'timeout',
  'stalemate',
  'agreement',
  'repetition',
  'insufficient',
  'fifty-move',
  'abort',
  'missed',
  'left',
  'completed',
  'forfeit',
  'resignation',
  'first move missed',
  'setup missed',
  'participant withdrew',
  'account deletion',
  'everyone else left',
  'opponent stayed away',
  'drawn while a player stayed away',
  'timeout vs insufficient material',
  'insufficient material',
  'fifty moves',
] as const;

export type MatchHistoryReason = (typeof MATCH_HISTORY_REASONS)[number];
const REASON_OTHER = 31;

const MATCH_HISTORY_PRESET_TIME_CONTROLS = [
  '1+0',
  '2+1',
  '3+0',
  '3+2',
  '5+0',
  '5+3',
  '10+0',
  '10+5',
  '15+10',
  '30+0',
  '30+20',
  '1d',
  '3d',
  '7d',
] as const;

const LIVE_MINUTES = [1, 2, 3, 5, 10, 15, 30] as const;
const ADJUSTABLE_BASE = 15;
const TIME_CONTROL_CUSTOM = 1023;
const TIME_CONTROL_BY_ID: ReadonlyMap<string, number> = new Map(
  MATCH_HISTORY_PRESET_TIME_CONTROLS.map((id, index) => [id, index + 1])
);
const TIME_CONTROL_BY_CODE: ReadonlyMap<number, string> = new Map(
  MATCH_HISTORY_PRESET_TIME_CONTROLS.map((id, index) => [index + 1, id])
);

const SIDE_ERASED_FLAG: Readonly<Record<GameSide, number>> = {
  white: META_FLAG.erasedWhite,
  black: META_FLAG.erasedBlack,
  red: META_FLAG.erasedRed,
  blue: META_FLAG.erasedBlue,
};

const SIDE_WINNER_FLAG: Readonly<Record<GameSide, number>> = {
  white: META_FLAG.winnerWhite,
  black: META_FLAG.winnerBlack,
  red: META_FLAG.winnerRed,
  blue: META_FLAG.winnerBlue,
};

const SIDE_STAND_IN_FLAG: Readonly<Record<GameSide, number>> = {
  white: META_FLAG.standInWhite,
  black: META_FLAG.standInBlack,
  red: META_FLAG.standInRed,
  blue: META_FLAG.standInBlue,
};

export const EXTRA_SEAT_NUMBER: Readonly<Record<'red' | 'blue', number>> = {
  red: 2,
  blue: 3,
};

const SIDE_LIST: readonly GameSide[] = ['white', 'black', 'red', 'blue'];

export type MatchHistoryMeta = {
  readonly codecVersion: number;
  readonly gameKind: MatchHistoryGameKind;
  readonly timeControlId: number;
  readonly outcome: MatchHistoryOutcome;
  readonly reasonCode: number;
  readonly flags: number;
};

export type MatchHistoryRatings = {
  readonly whiteBefore: number;
  readonly whiteDiff: number;
  readonly blackBefore: number;
  readonly blackDiff: number;
};

const RATING_BITS = 13n;
const RATING_MASK = 0x1fffn;
const DIFF_BITS = 11n;
const DIFF_MASK = 0x7ffn;
const DIFF_BIAS = 1024;
const DIFF_MIN = -1024;
const DIFF_MAX = 1023;
const MAX_RATING = 8191;

function parseBigIntMeta(raw: unknown): bigint | null {
  if (typeof raw === 'bigint') return raw >= 0n ? raw : null;
  if (typeof raw === 'number') {
    return Number.isSafeInteger(raw) && raw >= 0 ? BigInt(raw) : null;
  }
  if (typeof raw === 'string' && /^\d+$/.test(raw)) return BigInt(raw);
  return null;
}

function toSafeNumber(value: bigint, label: string): number {
  assert.ok(value >= 0n, `${label} must be non-negative`);
  assert.ok(
    value <= BigInt(Number.MAX_SAFE_INTEGER),
    `${label} must stay within JS safe integer precision`
  );
  return Number(value);
}

function gameKindCodeOf(gameId: string | null | undefined): number {
  const index = MATCH_HISTORY_GAME_KINDS.findIndex((kind) => kind === gameId);
  return index >= 0 ? index : 0;
}

function gameIdOfKindCode(code: number): MatchHistoryGameKind {
  return MATCH_HISTORY_GAME_KINDS[code] ?? 'unknown';
}

function outcomeCodeOf(outcome: string | null | undefined): number {
  const index = MATCH_HISTORY_OUTCOMES.findIndex((entry) => entry === outcome);
  return index >= 0 ? index : 6;
}

function reasonCodeOf(reason: string | null | undefined): number {
  if (!reason) return 0;
  const index = MATCH_HISTORY_REASONS.findIndex((entry) => entry === reason);
  return index >= 0 ? index : REASON_OTHER;
}

function unlistedReasonOf(reason: string | null | undefined): string | null {
  return reason && reasonCodeOf(reason) === REASON_OTHER ? reason : null;
}

function reasonLabelOf(code: number): string {
  if (code === 0) return '';
  return MATCH_HISTORY_REASONS[code] ?? 'other';
}

function timeControlCodeOf(control: string | null | undefined): number {
  if (!control) return 0;
  const plain = control.split('/').at(-1) ?? control;
  const preset = TIME_CONTROL_BY_ID.get(plain);
  if (preset !== undefined) return preset;
  const match = /^(\d+)\+(\d+)$/.exec(plain);
  if (match === null) return TIME_CONTROL_CUSTOM;
  const minutesIndex = LIVE_MINUTES.findIndex(
    (value) => value === Number(match[1])
  );
  const inc = Number(match[2]);
  if (minutesIndex < 0 || inc < 0 || inc > 30) return TIME_CONTROL_CUSTOM;
  return ADJUSTABLE_BASE + (minutesIndex << 5) + inc;
}

function timeControlFromCode(code: number): string | null {
  if (code <= 0 || code >= TIME_CONTROL_CUSTOM) return null;
  const preset = TIME_CONTROL_BY_CODE.get(code);
  if (preset !== undefined) return preset;
  const offset = code - ADJUSTABLE_BASE;
  const minutes = LIVE_MINUTES[offset >> 5];
  const inc = offset & 0x1f;
  if (minutes === undefined || inc > 30) return null;
  return `${String(minutes)}+${String(inc)}`;
}

function winnersFlagMask(winners: readonly GameSide[]): number {
  return winners.reduce((mask, side) => mask | SIDE_WINNER_FLAG[side], 0);
}

function winnersFromFlags(flags: number): readonly GameSide[] {
  return SIDE_LIST.filter((side) => (flags & SIDE_WINNER_FLAG[side]) !== 0);
}

function standInsFlagMask(standIns: readonly GameSide[]): number {
  return standIns.reduce((mask, side) => mask | SIDE_STAND_IN_FLAG[side], 0);
}

function standInsFromFlags(flags: number): readonly GameSide[] {
  return SIDE_LIST.filter((side) => (flags & SIDE_STAND_IN_FLAG[side]) !== 0);
}

function erasedSeatFlag(side: GameSide): number {
  return SIDE_ERASED_FLAG[side];
}

function erasedSeatsFromFlags(flags: number): readonly GameSide[] {
  return SIDE_LIST.filter((side) => (flags & SIDE_ERASED_FLAG[side]) !== 0);
}

function packMatchHistoryMeta(meta: MatchHistoryMeta): number {
  assert.inRange(meta.codecVersion, 1, 15, 'codecVersion must fit in 4 bits');
  assert.inRange(meta.timeControlId, 0, 1023, 'timeControlId must fit 10 bits');
  assert.inRange(meta.reasonCode, 0, 31, 'reasonCode must fit in 5 bits');
  assert.inRange(meta.flags, 0, 0x1fffff, 'flags must fit in 21 bits');
  const gameKind = BigInt(gameKindCodeOf(meta.gameKind));
  const outcome = BigInt(outcomeCodeOf(meta.outcome));
  const packed =
    BigInt(meta.codecVersion) |
    (gameKind << GAME_KIND_SHIFT) |
    (BigInt(meta.timeControlId) << TIME_CONTROL_SHIFT) |
    (outcome << OUTCOME_SHIFT) |
    (BigInt(meta.reasonCode) << REASON_SHIFT) |
    (BigInt(meta.flags) << FLAGS_SHIFT);
  return toSafeNumber(packed, 'match_history.meta');
}

function unpackMatchHistoryMeta(raw: unknown): MatchHistoryMeta | null {
  const packed = parseBigIntMeta(raw);
  if (packed === null) return null;
  const codecVersion = Number(packed & CODEC_VERSION_MASK);
  if (codecVersion === 0) return null;
  const gameKind = gameIdOfKindCode(
    Number((packed >> GAME_KIND_SHIFT) & GAME_KIND_MASK)
  );
  const timeControlId = Number(
    (packed >> TIME_CONTROL_SHIFT) & TIME_CONTROL_MASK
  );
  const outcomeCode = Number((packed >> OUTCOME_SHIFT) & OUTCOME_MASK);
  const outcome = MATCH_HISTORY_OUTCOMES[outcomeCode];
  if (outcome === undefined) return null;
  const reasonCode = Number((packed >> REASON_SHIFT) & REASON_MASK);
  const flags = Number((packed >> FLAGS_SHIFT) & FLAGS_MASK);
  return { codecVersion, gameKind, timeControlId, outcome, reasonCode, flags };
}

function packMatchHistoryRatings(
  ratings: MatchHistoryRatings | null
): number | null {
  if (ratings === null) return null;
  assert.inRange(ratings.whiteBefore, 0, MAX_RATING, 'whiteBefore range');
  assert.inRange(ratings.blackBefore, 0, MAX_RATING, 'blackBefore range');
  assert.inRange(ratings.whiteDiff, DIFF_MIN, DIFF_MAX, 'whiteDiff range');
  assert.inRange(ratings.blackDiff, DIFF_MIN, DIFF_MAX, 'blackDiff range');
  const wDiff = BigInt(ratings.whiteDiff + DIFF_BIAS);
  const bDiff = BigInt(ratings.blackDiff + DIFF_BIAS);
  const packed =
    BigInt(ratings.whiteBefore) |
    (wDiff << RATING_BITS) |
    (BigInt(ratings.blackBefore) << (RATING_BITS + DIFF_BITS)) |
    (bDiff << (RATING_BITS * 2n + DIFF_BITS));
  return toSafeNumber(packed, 'match_history.ratings');
}

function unpackMatchHistoryRatings(raw: unknown): MatchHistoryRatings | null {
  if (raw === null || raw === undefined) return null;
  const packed = parseBigIntMeta(raw);
  if (packed === null) return null;
  const whiteBefore = Number(packed & RATING_MASK);
  const whiteDiff = Number((packed >> RATING_BITS) & DIFF_MASK) - DIFF_BIAS;
  const blackBefore = Number(
    (packed >> (RATING_BITS + DIFF_BITS)) & RATING_MASK
  );
  const blackDiff =
    Number((packed >> (RATING_BITS * 2n + DIFF_BITS)) & DIFF_MASK) - DIFF_BIAS;
  return { whiteBefore, whiteDiff, blackBefore, blackDiff };
}

function seatLabelOrDeleted(
  ownerId: string | null | undefined,
  erased: boolean
): string {
  if (erased) return DELETED_ACCOUNT_LABEL;
  if (typeof ownerId !== 'string' || ownerId.length === 0) return '';
  return ownerId.startsWith('deleted:') ? DELETED_ACCOUNT_LABEL : ownerId;
}

export const META_CODES = {
  gameKind: gameKindCodeOf,
  reason: reasonCodeOf,
  reasonLabel: reasonLabelOf,
  unlistedReason: unlistedReasonOf,
  timeControl: timeControlCodeOf,
  timeControlLabel: timeControlFromCode,
} as const;

export const META_FLAGS = {
  winnersMask: winnersFlagMask,
  winners: winnersFromFlags,
  standInsMask: standInsFlagMask,
  standIns: standInsFromFlags,
  erasedFlag: erasedSeatFlag,
  erasedSeats: erasedSeatsFromFlags,
} as const;

const META_ERASED_MASK = 0x3c0000000n;

function hasErasedSeat(raw: unknown): boolean {
  const packed = parseBigIntMeta(raw);
  return packed !== null && (packed & META_ERASED_MASK) !== 0n;
}

export function hasMatchHistoryBinaryFlag(rawMeta: unknown): boolean {
  const meta = unpackMatchHistoryMeta(rawMeta);
  return meta !== null && (meta.flags & META_FLAG.chessBinary) !== 0;
}

export const MATCH_HISTORY_META = {
  pack: packMatchHistoryMeta,
  unpack: unpackMatchHistoryMeta,
  hasErasedSeat,
  seatLabel: seatLabelOrDeleted,
} as const;

export const MATCH_HISTORY_RATINGS = {
  pack: packMatchHistoryRatings,
  unpack: unpackMatchHistoryRatings,
} as const;
