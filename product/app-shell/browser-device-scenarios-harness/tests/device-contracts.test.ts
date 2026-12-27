import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { openApps, tabAt } from '@platform/browser-model-harness/browser-tabs';
import {
  freezeTab,
  openTab,
  showTab,
} from '@platform/browser-model-harness/tab-moves';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import type { DeviceApp } from '../src/device-world';
import { NOTES_KEY, PERSON_KEY } from '../src/page-script';
import { type DeviceParts, startWorld } from '../src/targets';
import { forDeviceLocks, onLocks } from './device-defects';

const engines = ['chromium', 'firefox', 'webkit'] as const;
const immediate = () => Promise.resolve();

async function pages(
  engine: (typeof engines)[number],
  parts: DeviceParts = {}
) {
  const session = await virtualTimeRuntime().open(1);
  const world = startWorld(session, parts, {
    tabs: 2,
    engine,
    refusesStorage: false,
  });
  await session.advanceTime(100);
  return { world, [Symbol.asyncDispose]: session.dispose };
}

function editAndSignIn({ id, device }: DeviceApp) {
  return [device.addNote(id, immediate), device.signIn(`person ${id}`)];
}

test('a refused device lock rejects each caller without touching storage or leaking an error', async () => {
  const denied = new DOMException('lock refused', 'SecurityError');
  await using opened = await pages('chromium', {
    tamper: onLocks(forDeviceLocks(() => () => Promise.reject(denied))),
  });
  const { world } = opened;
  const edits = openApps(world).map(({ device, id }) =>
    device.addNote(id, immediate)
  );
  const replies = Promise.allSettled(edits);
  await world.session.advanceTime(100);
  expect(await Promise.race([replies, 'pending'])).toEqual([
    { status: 'rejected', reason: denied },
    { status: 'rejected', reason: denied },
  ]);
  expect(world.browser.deviceArea.values().has(NOTES_KEY)).toBe(false);
  expect(world.browser.problems).toEqual([]);
});

for (const engine of engines) {
  test(`${engine} returns refused reads and writes to callers, then both pages and a new page save`, async () => {
    await using opened = await pages(engine);
    const { world } = opened;
    const { browser, session } = world;
    const original = openApps(world);
    browser.troubles.areasAreRefused = true;
    const reads = Promise.allSettled(
      original.map(({ device, id }) => device.addNote(id, immediate))
    );
    await session.advanceTime(100);
    expect(await Promise.race([reads, 'pending'])).toEqual(
      original.map(() => ({
        status: 'rejected',
        reason: expect.objectContaining({ name: 'SecurityError' }),
      }))
    );
    browser.troubles.areasAreRefused = false;
    browser.deviceArea.limitTo(0);
    const writes = Promise.allSettled(original.flatMap(editAndSignIn));
    await session.advanceTime(100);
    expect(await Promise.race([writes, 'pending'])).toEqual(
      Array.from({ length: 4 }, () => ({
        status: 'rejected',
        reason: expect.objectContaining({ name: 'QuotaExceededError' }),
      }))
    );
    expect(browser.deviceArea.values().size).toBe(0);
    expect(browser.problems).toEqual([]);

    browser.deviceArea.limitTo(null);
    openTab(world, 2);
    const fresh = present(tabAt(world, 2).app, 'new page');
    const saved: number[] = [];
    for (const app of [...original, fresh]) {
      const replies = Promise.allSettled(editAndSignIn(app));
      await session.advanceTime(100);
      expect(await Promise.race([replies, 'pending'])).toEqual([
        { status: 'fulfilled', value: undefined },
        { status: 'fulfilled', value: undefined },
      ]);
      saved.push(app.id);
      const kept = browser.deviceArea.values();
      expect(kept.get(NOTES_KEY)).toBe(JSON.stringify({ 'notes/list': saved }));
      expect(kept.get(PERSON_KEY)).toBe(`person ${app.id}`);
    }
    expect(saved).toHaveLength(3);
    expect(browser.problems).toEqual([]);
  });

  test(`${engine} answers a paused edit, a waiting edit and queued sign-ins when both pages return`, async () => {
    await using opened = await pages(engine);
    const { world } = opened;
    const { session, browser } = world;
    const first = present(tabAt(world, 0).app, 'first page');
    const second = present(tabAt(world, 1).app, 'second page');
    const held = first.device.addNote(
      1,
      () =>
        new Promise<void>((resolve) => {
          first.page.thread.timers.setTimeout(resolve, 500);
        })
    );
    await session.advanceTime(10);
    const queued = second.device.addNote(2, immediate);
    const signIns = [first, second].map(({ page, device, id }) => {
      const answer = Promise.withResolvers<void>();
      page.thread.later(
        () => answer.resolve(device.signIn(`person ${id}`)),
        100
      );
      return answer.promise;
    });
    const requests = [held, queued, ...signIns];
    const answers = Promise.allSettled(requests);
    freezeTab(world, 0);
    freezeTab(world, 1);
    await session.advanceTime(1_000);
    expect(await Promise.race([...requests, 'pending'])).toBe('pending');
    expect(browser.deviceArea.values().size).toBe(0);
    showTab(world, 0);
    showTab(world, 1);
    await session.advanceTime(1_000);
    expect(await Promise.race([answers, 'pending'])).toEqual(
      requests.map(() => ({ status: 'fulfilled', value: undefined }))
    );
    expect(browser.deviceArea.values().get(NOTES_KEY)).toBe(
      JSON.stringify({ 'notes/list': [1, 2] })
    );
    expect(browser.problems).toEqual([]);
  });
}
