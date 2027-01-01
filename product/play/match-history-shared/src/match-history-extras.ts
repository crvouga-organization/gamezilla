export type MatchHistorySeatKindCode = 'p' | 'b' | 'l' | 'o' | 'c' | 'i';

export type GenericHistoryExtras = {
  readonly san?: readonly string[];
  readonly sk?: readonly MatchHistorySeatKindCode[];
  readonly or?: string;
  readonly to?: string;
  readonly mn?: number;
  readonly inc?: number;
  readonly df?: readonly string[];
  readonly st?: number;
  readonly gm?: 'vs-human' | 'vs-bot';
  readonly pg?: string;
};

const SEAT_KIND_CODES = new Set<string>(['p', 'b', 'l', 'o', 'c', 'i']);
const DIFFICULTIES = new Set<string>(['easy', 'medium', 'hard']);

function isSeatKinds(value: unknown): value is MatchHistorySeatKindCode[] {
  return (
    Array.isArray(value) &&
    value.length >= 2 &&
    value.length <= 4 &&
    value.every(
      (entry) => typeof entry === 'string' && SEAT_KIND_CODES.has(entry)
    )
  );
}

function isDifficulties(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length >= 2 &&
    value.length <= 4 &&
    value.every((entry) => typeof entry === 'string' && DIFFICULTIES.has(entry))
  );
}

function isStringList(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every((entry) => typeof entry === 'string')
  );
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isPlainObject(
  value: unknown
): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function ownRecord(raw: unknown): Readonly<Record<string, unknown>> | null {
  return isPlainObject(raw) ? Object.fromEntries(Object.entries(raw)) : null;
}

function readTextExtras(
  obj: Readonly<Record<string, unknown>>
): GenericHistoryExtras {
  const mode = obj['gm'];
  return {
    ...(isStringList(obj['san']) ? { san: obj['san'] } : {}),
    ...(isSeatKinds(obj['sk']) ? { sk: obj['sk'] } : {}),
    ...(typeof obj['or'] === 'string' ? { or: obj['or'] } : {}),
    ...(typeof obj['to'] === 'string' ? { to: obj['to'] } : {}),
    ...(mode === 'vs-human' || mode === 'vs-bot' ? { gm: mode } : {}),
    ...(typeof obj['pg'] === 'string' ? { pg: obj['pg'] } : {}),
  };
}

function readNumericExtras(
  obj: Readonly<Record<string, unknown>>
): GenericHistoryExtras {
  return {
    ...(isNonNegativeInt(obj['mn']) ? { mn: obj['mn'] } : {}),
    ...(isNonNegativeInt(obj['inc']) ? { inc: obj['inc'] } : {}),
    ...(isDifficulties(obj['df']) ? { df: obj['df'] } : {}),
    ...(isNonNegativeInt(obj['st']) ? { st: obj['st'] } : {}),
  };
}

export function readHistoryExtras(
  raw: unknown
): GenericHistoryExtras | undefined {
  const obj = ownRecord(raw);
  if (obj === null) return undefined;
  return { ...readTextExtras(obj), ...readNumericExtras(obj) };
}
