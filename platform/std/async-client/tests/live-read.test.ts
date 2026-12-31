import { expect, test } from 'bun:test';
import { createLiveRead } from '@platform/async-client/live-read';
import { createRoot, createSignal, flush } from 'solid-js';

function pages() {
  const [source, ask] = createSignal({ page: 1 });
  const reads: number[] = [];
  const { live, dispose } = createRoot((dispose) => ({
    live: createLiveRead(source, async ({ page }) => {
      reads.push(page);
      return `page ${page}`;
    }),
    dispose,
  }));
  async function settle() {
    for (let turn = 0; turn < 4; turn++) {
      flush();
      await Promise.resolve();
    }
    flush();
  }
  return { ask, reads, live, settle, dispose };
}

test('the same question under a new object keeps its answer and is not asked twice', async () => {
  const { ask, reads, live, settle, dispose } = pages();
  flush();
  expect(live.loading()).toBe(true);
  ask({ page: 1 });
  await settle();
  expect(live.shown()).toBe('page 1');
  expect(live.loading()).toBe(false);
  ask({ page: 1 });
  await settle();
  expect(live.loading()).toBe(false);
  expect(reads).toEqual([1]);
  ask({ page: 2 });
  flush();
  expect(live.loading()).toBe(true);
  await settle();
  expect(live.shown()).toBe('page 2');
  dispose();
});

test('reading again asks the same question once more and settles', async () => {
  const { reads, live, settle, dispose } = pages();
  await settle();
  const again = live.reread();
  await settle();
  await again;
  expect(reads).toEqual([1, 1]);
  expect(live.loading()).toBe(false);
  dispose();
});
