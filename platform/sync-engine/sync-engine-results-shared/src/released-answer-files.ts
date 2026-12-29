import type { QueryTables } from '@platform/sync-engine-shared/queries-types';

export const RELEASED_ANSWERS_INDEX = 'index.json';

export const RELEASE_ANSWERS_DIRECTORY = 'answers';

export type ReleasedAnswersIndex = ReadonlyMap<string, string>;

const HASH = /^[0-9a-f]{32,128}$/;

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isRows(
  value: unknown
): value is readonly Readonly<Record<string, unknown>>[] {
  return Array.isArray(value) && value.every(isRecord);
}

export function isQueryTables(value: unknown): value is QueryTables {
  return isRecord(value) && Object.values(value).every(isRows);
}

export function isAnswerHash(value: unknown): value is string {
  return typeof value === 'string' && HASH.test(value);
}

export function releasedAnswerFile(hash: string): string {
  return `${hash}.json`;
}

export function encodeReleasedAnswersIndex(
  index: ReleasedAnswersIndex
): string {
  return JSON.stringify(Object.fromEntries(index));
}

export function decodeReleasedAnswersIndex(text: string): ReleasedAnswersIndex {
  const value: unknown = JSON.parse(text);
  if (!isRecord(value))
    throw new Error('the list of released answers is not a list');
  return new Map(
    Object.entries(value).map(([question, hash]) => {
      if (!isAnswerHash(hash))
        throw new Error(`the released answer to ${question} names no file`);
      return [question, hash];
    })
  );
}

export function encodeReleasedTables(tables: QueryTables): string {
  return JSON.stringify(tables);
}

export function decodeReleasedTables(text: string): QueryTables {
  const value: unknown = JSON.parse(text);
  if (!isQueryTables(value))
    throw new Error('a released answer holds no tables');
  return value;
}
