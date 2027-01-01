import { isPlainRecord } from '@platform/message-shared/message';
import type { LogEntry } from './types';

export const LEGACY_UNSAVED_ENTRIES = 80;

export const MAX_UNSAVED_ENTRIES = 120;

export const MAX_UNSAVED_READ_ENTRIES = 120;

export type Unsaved = {
  readonly after: number;
  readonly ids: readonly string[];
  readonly seal: string;
};

export type UnsavedEntries = Omit<Unsaved, 'seal'> & {
  readonly entries: readonly LogEntry[];
};

export type ReturnedEntries = Unsaved & UnsavedEntries;

export type TakenBack = 'restored' | 'known' | 'refused';

export interface UnsavedStore {
  read(topic: string): Promise<ReturnedEntries | null>;
  save(topic: string): Promise<void>;
  takeBack(topic: string, returned: ReturnedEntries): Promise<TakenBack>;
  missingSince(topic: string, now: number): Promise<number | null>;
  settle(topic: string): Promise<void>;
}

export function unsavedText(
  topic: string,
  { after, ids, entries }: UnsavedEntries
): string {
  return JSON.stringify([topic, after, ids, entries]);
}

function isPlaceInTheLog(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function areNames(value: unknown): value is readonly string[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.length <= MAX_UNSAVED_READ_ENTRIES &&
    value.every((name) => typeof name === 'string')
  );
}

export function parseUnsaved(raw: unknown): Unsaved | null {
  if (!isPlainRecord(raw)) return null;
  const { after, ids, seal } = raw;
  if (!isPlaceInTheLog(after) || !areNames(ids)) return null;
  if (typeof seal !== 'string' || seal.length === 0) return null;
  return { after, ids, seal };
}

export function parseReturnedEntries(
  raw: unknown,
  isEntry: (value: unknown) => value is LogEntry
): ReturnedEntries | null {
  const unsaved = parseUnsaved(raw);
  if (unsaved === null || !isPlainRecord(raw)) return null;
  const { entries } = raw;
  if (!Array.isArray(entries) || entries.length !== unsaved.ids.length)
    return null;
  if (!entries.every(isEntry)) return null;
  const continues = entries.every(
    ({ seq }, at) => seq === unsaved.after + at + 1
  );
  return continues ? { ...unsaved, entries } : null;
}

export function returnedEntries(
  unsaved: Unsaved | null,
  log: readonly LogEntry[]
): ReturnedEntries | null {
  if (unsaved === null) return null;
  const entries = log.slice(-unsaved.ids.length);
  return entries[0]?.seq === unsaved.after + 1 &&
    entries.length === unsaved.ids.length
    ? { ...unsaved, entries }
    : null;
}
