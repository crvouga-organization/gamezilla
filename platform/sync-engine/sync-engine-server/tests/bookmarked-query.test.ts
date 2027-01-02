import { describe, expect, test } from 'bun:test';
import {
  answerWithBookmark,
  type ChangesBehind,
} from '@platform/sync-engine-server/bookmarked-query';
import {
  type Bookmark,
  markBefore,
  NO_BOOKMARK_YET,
} from '@platform/sync-engine-shared/bookmark';
import type { QueryResponse, QueryRow } from '@platform/sync-engine-shared/v2';

const MARK = '2026-01-02T03:04:00.000Z';
const FINISHED: QueryRow = {
  id: 'finished',
  created_at: '2026-01-02T03:05:00.000Z',
};
const ROWS_ALLOWED = 3;

const withRows = (notes: readonly QueryRow[]): QueryResponse => ({
  status: 'ok',
  checkpoint: '1',
  hash: 'hash',
  tables: { notes },
});

async function ask(options: {
  readonly held?: string;
  readonly response?: QueryResponse;
  readonly changesBehind?: ChangesBehind;
  readonly nowMs?: number;
}) {
  const asked: (Bookmark | undefined)[] = [];
  const seenNowMs: (number | undefined)[] = [];
  const response = await answerWithBookmark({
    changesBehind: options.changesBehind ?? '0',
    limit: ROWS_ALLOWED,
    held: options.held ?? NO_BOOKMARK_YET,
    nowMs: options.nowMs,
    bookmark: {
      next: ({ notes = [] }, isWhole, nowMs) => {
        seenNowMs.push(nowMs);
        return isWhole ? markBefore({ settled: notes, keep: 1 }) : null;
      },
      open: async () => [],
    },
    async answer(bookmark) {
      asked.push(bookmark);
      return options.response ?? withRows([FINISHED]);
    },
  });
  return {
    asked,
    seenNowMs,
    bookmark: 'bookmark' in response ? response.bookmark : undefined,
    response,
  };
}

describe('a list asked for in full', () => {
  test('comes with a bookmark that counts what changes behind it from the start', async () => {
    const { asked, bookmark } = await ask({ changesBehind: '2' });
    expect(asked).toEqual([undefined]);
    expect(bookmark).toBe(`0@${MARK}`);
  });

  test('comes without a bookmark when rows may have been left out', async () => {
    const full = Array.from({ length: ROWS_ALLOWED }, () => FINISHED);
    expect((await ask({ response: withRows(full) })).bookmark).toBeUndefined();
    expect(
      (await ask({ response: withRows(full.slice(1)) })).bookmark
    ).toBeDefined();
  });

  test('comes without a bookmark when there is nothing to keep in view', async () => {
    expect((await ask({ response: withRows([]) })).bookmark).toBeUndefined();
  });

  test('stays refused when it is refused', async () => {
    const { response } = await ask({ response: { status: 'denied' } });
    expect(response).toEqual({ status: 'denied' });
  });

  test('is what an unreadable bookmark leads to', async () => {
    const { asked } = await ask({ held: 'gibberish' });
    expect(asked).toEqual([undefined]);
  });

  test('forwards nowMs to bookmark.next', async () => {
    const { seenNowMs } = await ask({ nowMs: 1_234_567 });
    expect(seenNowMs).toEqual([1_234_567]);
  });
});

describe('a list asked for from a bookmark', () => {
  const since = (changedBehind: boolean): Bookmark => ({
    mark: MARK,
    open: ['entry'],
    changedBehind,
  });
  const known = (count: string) => count;
  const countedMeanwhile = (count: string) => async () => count;

  test.each([
    ['is read once while nothing behind it changed', known('2'), [false], '2'],
    ['is read with what changed behind it', known('3'), [true], '3'],
    [
      'is read once when the count turns out the same',
      countedMeanwhile('2'),
      [false],
      '2',
    ],
    [
      'is read again when the count turns out higher',
      countedMeanwhile('3'),
      [false, true],
      '3',
    ],
  ])('%s', async (_case, changesBehind, reads, counted) => {
    const { asked, bookmark } = await ask({
      changesBehind,
      held: `2@${MARK} entry`,
    });
    expect(asked).toEqual(reads.map(since));
    expect(bookmark).toBe(`${counted}@${MARK}`);
  });
});
