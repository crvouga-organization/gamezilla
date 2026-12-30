import { describe, expect, test } from 'bun:test';
import { assertProperty } from '@platform/property-shared/assert-property';
import {
  bookmarkSamples,
  bookmarkToken,
  heldBehind,
  markBefore,
  readBookmarkToken,
  tokenAlone,
  tokenNaming,
} from '@platform/sync-engine-shared/bookmark';
import fc from 'fast-check';

const MARK = '2026-01-02T03:04:05.678Z';

const arbMark = fc
  .date({
    min: new Date('2020-01-01T00:00:00.000Z'),
    max: new Date('2040-01-01T00:00:00.000Z'),
    noInvalidDate: true,
  })
  .map((at) => at.toISOString());

const arbId = fc.stringMatching(/^[\w.:-]{1,40}$/);

const finished = (at: string | Date) => ({ id: String(at), created_at: at });

describe('a bookmark on the wire', () => {
  test('is read back as it was written, with every entry it names', () => {
    assertProperty(
      'a bookmark is read back as it was written',
      fc.property(
        arbMark,
        fc.bigInt({ min: 0n, max: 10n ** 19n }),
        fc.uniqueArray(arbId, { maxLength: 100 }),
        (mark, changesBehind, open) => {
          const alone = bookmarkToken({
            mark,
            changesBehind: `${changesBehind}`,
          });
          const naming = tokenNaming(alone, open);
          expect(readBookmarkToken(naming)).toEqual({
            mark,
            changesBehind: `${changesBehind}`,
            open: open.toSorted(),
          });
          expect(tokenAlone(naming ?? '')).toBe(alone);
        }
      )
    );
  });

  test('names each open entry once and in the same order', () => {
    const alone = bookmarkToken({ mark: MARK, changesBehind: '3' });
    expect(tokenNaming(alone, ['b', 'a', 'b'])).toBe(`${alone} a b`);
  });

  test('keeps the entries it names when the phone checks its own copy', () => {
    expect(heldBehind(`3@${MARK} a`)).toEqual({
      bookmark: { mark: MARK, open: ['a'], changedBehind: false },
    });
    expect(heldBehind(null)).toEqual({});
  });
});

describe('a bookmark that cannot be used', () => {
  test('is not sent when an entry cannot be named', () => {
    const alone = bookmarkToken({ mark: MARK, changesBehind: '3' });
    expect(tokenNaming(alone, ['two words'])).toBeUndefined();
    expect(tokenNaming(alone, ["a'; DROP TABLE"])).toBeUndefined();
    expect(tokenNaming(alone, [''])).toBeUndefined();
  });

  test('is not sent when more than 100 entries are open', () => {
    const alone = bookmarkToken({ mark: MARK, changesBehind: '3' });
    const open = Array.from({ length: 101 }, (_, n) => `entry-${n}`);
    expect(tokenNaming(alone, open)).toBeUndefined();
    expect(tokenNaming(alone, open.slice(1))).toBeDefined();
  });

  test('is not read when it is too long, unfinished or missing', () => {
    const long = Array.from({ length: 90 }, (_, n) => `${n}`.padEnd(100, 'x'));
    for (const token of [
      null,
      undefined,
      '',
      MARK,
      `@${MARK}`,
      '3@',
      `-1@${MARK}`,
      `3@${MARK} `,
      `3@${MARK}  a`,
      `3@${MARK} ${long.join(' ')}`,
    ])
      expect(readBookmarkToken(token)).toBeNull();
  });
});

describe('where the next bookmark is set', () => {
  test('one minute before the oldest of the latest entries kept in view', () => {
    const settled = [
      finished('2026-01-01T10:00:00.000Z'),
      finished(new Date('2026-01-03T10:00:00.000Z')),
      finished('2026-01-02T10:00:00.000Z'),
    ];
    expect(markBefore({ settled, keep: 2 })).toBe('2026-01-02T09:59:00.000Z');
    expect(markBefore({ settled, keep: 3 })).toBe('2026-01-01T09:59:00.000Z');
  });

  test('nowhere while fewer entries are finished', () => {
    const settled = [finished('2026-01-01T10:00:00.000Z')];
    expect(markBefore({ settled, keep: 2 })).toBeNull();
    expect(markBefore({ settled: [], keep: 1 })).toBeNull();
  });

  test('nowhere when an entry has no readable time', () => {
    const settled = [
      finished('2026-01-01T10:00:00.000Z'),
      { id: 'odd', created_at: null },
    ];
    expect(markBefore({ settled, keep: 1 })).toBeNull();
  });
});

test('a list with a bookmark is described by everything it may ask', () => {
  expect(bookmarkSamples({})).toEqual([{}]);
  const asks = bookmarkSamples({
    bookmark: { next: () => null, open: async () => [] },
  });
  expect(asks.map(({ bookmark }) => bookmark?.changedBehind)).toEqual([
    undefined,
    false,
    true,
  ]);
});
