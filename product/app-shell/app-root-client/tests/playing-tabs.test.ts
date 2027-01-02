import { expect, test } from 'bun:test';
import { createKeptScroll } from '@product/app-root-client/kept-scroll';
import { createPlayingTabs } from '@product/app-root-client/playing-tabs';

const settled = async () => {
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
};

function sharedLocks() {
  const names = new Set<string>();
  return {
    held: async () => [...names],
    hold: async <T>(
      name: string,
      _options: object,
      work: (isMine: boolean) => T | Promise<T>
    ): Promise<T> => {
      names.add(name);
      try {
        return await work(true);
      } finally {
        names.delete(name);
      }
    },
  };
}

test('a page waits for a match in another page, never for its own', async () => {
  const locks = sharedLocks();
  const first = createPlayingTabs(locks, 'first');
  const second = createPlayingTabs(locks, 'second');
  first.report(true);
  first.report(true);
  expect(await first.isAnotherPlaying()).toBe(false);
  expect(await second.isAnotherPlaying()).toBe(true);
  first.report(false);
  await settled();
  expect(await second.isAnotherPlaying()).toBe(false);
});

test('a browser without shared locks still updates', async () => {
  const only = createPlayingTabs(null, 'only');
  only.report(true);
  expect(await only.isAnotherPlaying()).toBe(false);
});

test('every screen comes back where it was scrolled, once', () => {
  const stored = new Map<string, string>();
  const carried: unknown[] = [];
  let touch: () => void = () => undefined;
  const scroll = createKeptScroll(
    {
      get: (key) => stored.get(key),
      set: (key, value) => void stored.set(key, value),
      remove: (key) => void stored.delete(key),
    },
    'scroll',
    {
      positions: () => [['/more', 320]],
      carry: (positions) => void carried.push(positions),
    },
    (run) => {
      touch = run;
    }
  );
  scroll.keep();
  scroll.restore();
  scroll.restore();
  expect(carried).toEqual([[['/more', 320]]]);
  touch();
  expect(carried.at(-1)).toEqual([]);
  for (const wrong of ['{', '{}', '[1,["/"],["/", "x"]]']) {
    stored.set('scroll', wrong);
    scroll.restore();
    expect(carried.at(-1)).toEqual([]);
  }
});
