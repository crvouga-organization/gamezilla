import {
  canonicalJson,
  sqliteWireValue,
} from '@platform/sync-engine-shared/canonical';
import type { Row } from './database';

const LONGEST_VALUE = 160;

const HOLDS_JSON = /^[[{]/;

const DEEPEST_JSON = 4;

function opened(value: unknown): unknown {
  if (typeof value !== 'string' || !HOLDS_JSON.test(value)) return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

function openedWithin(text: string): string {
  try {
    return canonicalJson(
      JSON.parse(text, (_key, part: unknown) => opened(part))
    );
  } catch {
    return text;
  }
}

function meaningOf(text: string): string {
  let meaning = text;
  for (let layer = 0; layer < DEEPEST_JSON; layer += 1)
    if (HOLDS_JSON.test(meaning)) meaning = openedWithin(meaning);
  return meaning;
}

const textOf = (value: unknown): string => String(sqliteWireValue(value));

export const meansTheSame = (one: string, other: string): boolean =>
  one === other || meaningOf(one) === meaningOf(other);

export const short = (text: string): string => text.slice(0, LONGEST_VALUE);

type Difference = { readonly at: string; readonly text: string };

export function rowDifference(
  local: Row | undefined,
  right: Row
): Difference | null {
  if (local === undefined) return { at: 'a row', text: 'the row is missing' };
  for (const [column, value] of Object.entries(right)) {
    const shown = textOf(local[column]);
    const wanted = textOf(value);
    if (!meansTheSame(shown, wanted))
      return { at: column, text: `${short(shown)} and not ${short(wanted)}` };
  }
  return null;
}
