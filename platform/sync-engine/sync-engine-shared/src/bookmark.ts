import { assert } from '@platform/assert-shared/singleton';
import type { QueryCtx } from './queries-types';
import type { QueryRow } from './v2';

export type Bookmark = {
  readonly mark: string;
  readonly open: readonly string[];
  readonly changedBehind: boolean;
};

export type QueryBookmark<P = unknown> = {
  readonly next: (
    tables: Readonly<Record<string, readonly QueryRow[]>>,
    isWhole: boolean,
    nowMs?: number
  ) => string | null;
  readonly open: (
    ctx: Pick<QueryCtx, 'db' | 'env'>,
    params: P
  ) => Promise<readonly string[]>;
};

type BookmarkToken = {
  readonly mark: string;
  readonly changesBehind: string;
  readonly open: readonly string[];
};

export const BEHIND_BOOKMARKS = 'behind-bookmarks';

export const NO_BOOKMARK_YET = '';

const MOST_OPEN = 100;

const TOKEN_MAX_LENGTH = 8_192;

const TOKEN_FORMAT = /^(\d{1,20})@([\w.:-]+)((?: [\w.:-]+)*)$/;

const SAMPLE = { mark: new Date(0).toISOString(), open: ['entry'] };

const WRITES_OVERLAP_MS = 60_000;

export function bookmarkSamples(
  query: { readonly bookmark?: unknown } | object
): readonly { readonly bookmark?: Bookmark }[] {
  if (!('bookmark' in query) || query.bookmark === undefined) return [{}];
  return [
    {},
    { bookmark: { ...SAMPLE, changedBehind: false } },
    { bookmark: { ...SAMPLE, changedBehind: true } },
  ];
}

export function bookmarkToken(held: Omit<BookmarkToken, 'open'>): string {
  const token = `${held.changesBehind}@${held.mark}`;
  assert.ok(readBookmarkToken(token) !== null, 'a bookmark can be read again');
  return token;
}

export function readBookmarkToken(
  token: string | null | undefined
): BookmarkToken | null {
  if (token === null || token === undefined) return null;
  if (token.length > TOKEN_MAX_LENGTH) return null;
  const [, changesBehind, mark, open] = TOKEN_FORMAT.exec(token) ?? [];
  if (changesBehind === undefined || mark === undefined) return null;
  const ids = (open ?? '').split(' ').filter((id) => id.length > 0);
  return ids.length > MOST_OPEN ? null : { changesBehind, mark, open: ids };
}

export function tokenNaming(
  token: string,
  open: readonly string[]
): string | undefined {
  const unique = new Set(open);
  const naming = [token, ...[...unique].sort()].join(' ');
  const { length } = readBookmarkToken(naming)?.open ?? [];
  return length === unique.size ? naming : undefined;
}

export function tokenAlone(token: string): string {
  const [alone] = token.split(' ');
  assert.defined(alone, 'a bookmark starts with its mark');
  return alone;
}

export function heldBehind(token: string | null | undefined): {
  readonly bookmark?: Bookmark;
} {
  const held = readBookmarkToken(token);
  return held === null
    ? {}
    : {
        bookmark: { mark: held.mark, open: held.open, changedBehind: false },
      };
}

function momentOf(row: QueryRow): number {
  const at = row['created_at'];
  return at instanceof Date ? at.getTime() : Date.parse(String(at));
}

export function markBefore(args: {
  readonly settled: readonly QueryRow[];
  readonly keep: number;
}): string | null {
  const { settled, keep } = args;
  assert.positiveInteger(keep, 'a list keeps its latest entries in view');
  const moments = settled.map(momentOf);
  if (moments.some(Number.isNaN)) return null;
  const latest = moments.sort((a, b) => b - a)[keep - 1];
  return latest === undefined
    ? null
    : new Date(latest - WRITES_OVERLAP_MS).toISOString();
}
