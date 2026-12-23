import { expect, test } from 'bun:test';
import { createInMemoryPage } from '@pkgs/browser-root-shared-ts/in-memory-page-lifecycle';
import { createInMemoryTabLocks } from '@pkgs/browser-root-shared-ts/in-memory-tab-locks';
import {
  clearPrefix,
  entriesWithPrefix,
  type StorageArea,
} from '@pkgs/browser-root-shared-ts/storage-area';

function areaOf(entries: Record<string, string>): StorageArea {
  const kept = new Map(Object.entries(entries));
  return {
    get: (key) => kept.get(key) ?? null,
    set: (key, value) => void kept.set(key, value),
    remove: (key) => void kept.delete(key),
    keys: () => [...kept.keys()],
  };
}

test('a prefix reads and clears only its own entries', () => {
  const area = areaOf({ 'a.one': '1', 'a.two': '2', b: '3' });
  expect(entriesWithPrefix(area, 'a.')).toEqual({ one: '1', two: '2' });
  clearPrefix(area, 'a.');
  expect(area.keys()).toEqual(['b']);
});

test('one holder at a time, and the next in line takes over', async () => {
  const locks = createInMemoryTabLocks();
  const done = Promise.withResolvers<void>();
  const said: string[] = [];
  const first = locks.hold('x', {}, () => {
    said.push('first');
    return done.promise;
  });
  const second = locks.hold('x', {}, () => void said.push('second'));
  await Promise.resolve();
  expect(await locks.hold('x', { ifAvailable: true }, (mine) => mine)).toBe(
    false
  );
  expect(said).toEqual(['first']);
  expect(locks.waiting('x')).toBe(1);
  done.resolve();
  await Promise.all([first, second]);
  expect(said).toEqual(['first', 'second']);
  expect(await locks.held()).toEqual([]);
});

test('somebody who stops waiting leaves the line', async () => {
  const locks = createInMemoryTabLocks();
  const done = Promise.withResolvers<void>();
  const first = locks.hold('x', {}, () => done.promise);
  const waiting = new AbortController();
  const second = locks.hold('x', { signal: waiting.signal }, () => 'mine');
  waiting.abort(new Error('gave up'));
  await expect(second).rejects.toThrow('gave up');
  expect(locks.waiting('x')).toBe(0);
  done.resolve();
  await first;
});

test('whoever asked to hear first hears first, and nobody hears after stopping', () => {
  const { page, leave } = createInMemoryPage();
  const said: string[] = [];
  page.onLeave(() => said.push('later'));
  page.onLeave(() => said.push('first'), { first: true });
  const stop = page.onLeave(() => said.push('stopped'));
  stop();
  leave(false);
  expect(said).toEqual(['first', 'later']);
});

test('hiding is told once', () => {
  const { page, setHidden } = createInMemoryPage();
  const told: boolean[] = [];
  page.onVisibility((isHidden) => told.push(isHidden));
  setHidden(true);
  setHidden(true);
  setHidden(false);
  expect(told).toEqual([true, false]);
});
