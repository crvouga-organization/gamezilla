import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createControllableLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import {
  canRestart,
  keepAppCurrent,
  type StagedUpdate,
} from '@product/app-root-client/live-update';
import {
  createReleaseJudge,
  parseRelease,
  parseRunningBuild,
} from '@product/app-root-client/release-signal';
import { createRestartLimit } from '@product/app-root-client/restart-limit';

async function settled() {
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
}

function openApp(worksInBackground = true) {
  const time = createHarnessClock();
  const device = createControllableLifecycle();
  const restarts: string[] = [];
  const release: { id: string | undefined } = { id: undefined };
  const state = {
    release,
    finds: 0,
    restarts,
    lastTouch: 0,
    now: 0,
    busy: false,
    draft: false,
    broken: false,
  };
  const app = keepAppCurrent({
    timers: time.timers,
    now: () => state.now,
    lifecycle: device.lifecycle,
    moment: {
      idleMs: () => state.now - state.lastTouch,
      isBusy: () => state.busy,
      wouldLose: () => state.draft,
    },
    worksInBackground,
    find: async (): Promise<StagedUpdate | undefined> => {
      state.finds += 1;
      const { id } = state.release;
      return id === undefined
        ? undefined
        : {
            id,
            apply: async () => {
              state.restarts.push(id);
              if (state.broken) throw new Error('refused');
            },
          };
    },
  });
  const wait = async (seconds: number, touching = false) => {
    for (let second = 0; second < seconds; second += 1) {
      state.now += 1_000;
      if (touching) state.lastTouch = state.now;
      time.clock.advance(1_000);
      await settled();
    }
  };
  return { state, app, wait, device };
}

test('an app left open restarts into a release within seconds, untouched', async () => {
  const { state, wait } = openApp();
  await wait(60);
  expect(state.restarts).toEqual([]);
  state.release.id = 'next';
  await wait(11);
  expect(state.restarts).toEqual(['next']);
});

test('someone using the app is never interrupted, and is updated when they pause', async () => {
  const { state, wait } = openApp();
  state.release.id = 'next';
  await wait(120, true);
  expect(state.restarts).toEqual([]);
  await wait(4);
  expect(state.restarts).toEqual([]);
  await wait(1);
  expect(state.restarts).toEqual(['next']);
});

test('a newer release replaces one still waiting', async () => {
  const { state, wait } = openApp();
  state.release.id = 'second';
  await wait(20, true);
  state.release.id = 'third';
  await wait(11, true);
  await wait(5);
  expect(state.restarts[0]).toBe('third');
});

test('a withdrawn release is dropped', async () => {
  const { state, wait } = openApp();
  state.release.id = 'bad';
  await wait(20, true);
  state.release.id = undefined;
  await wait(11, true);
  await wait(60);
  expect(state.restarts).toEqual([]);
});

test('leaving the page applies a waiting release at once', async () => {
  const { state, wait, device } = openApp();
  state.release.id = 'next';
  await wait(15, true);
  device.setForeground(false);
  await settled();
  expect(state.restarts).toEqual(['next']);
});

test('a phone leaves background work to its own updater and checks on return', async () => {
  const { state, wait, device } = openApp(false);
  await wait(1);
  device.setForeground(false);
  state.release.id = 'next';
  const before = state.finds;
  await wait(60);
  expect(state.finds).toBe(before);
  state.lastTouch = state.now;
  device.setForeground(true);
  await settled();
  expect(state.finds).toBe(before + 1);
  expect(state.restarts).toEqual([]);
  await wait(5);
  expect(state.restarts).toEqual(['next']);
});

test('an offline app neither checks nor restarts until the network returns', async () => {
  const { state, wait, device } = openApp();
  await wait(1);
  device.setOnline(false);
  state.release.id = 'next';
  const before = state.finds;
  await wait(60);
  expect(state.finds).toBe(before);
  device.setOnline(true);
  await wait(1);
  expect(state.restarts).toEqual(['next']);
});

test('a restart that fails is tried again a minute later, not every second', async () => {
  const { state, wait } = openApp();
  state.broken = true;
  state.release.id = 'next';
  await wait(60);
  expect(state.restarts).toHaveLength(1);
  await wait(60);
  expect(state.restarts).toHaveLength(2);
});

test('a closed app stops checking', async () => {
  const { state, app, wait } = openApp();
  await wait(1);
  app.stop();
  const before = state.finds;
  state.release.id = 'next';
  await wait(60);
  expect([state.finds, state.restarts.length]).toEqual([before, 0]);
});

test('a match waits for a long pause, less so once the release is overdue', () => {
  const moment = (idle: number, busy = true, loses = false) => ({
    idleMs: () => idle,
    isBusy: () => busy,
    wouldLose: () => loses,
  });
  const fresh = { foreground: true, waitedMs: 0 };
  const overdue = { foreground: true, waitedMs: 300_000 };
  const hidden = { foreground: false, waitedMs: 0 };
  expect(canRestart(moment(29_999), fresh)).toBe(false);
  expect(canRestart(moment(30_000), fresh)).toBe(true);
  expect(canRestart(moment(9_999), overdue)).toBe(false);
  expect(canRestart(moment(10_000), overdue)).toBe(true);
  expect(canRestart(moment(0), hidden)).toBe(true);
  for (const state of [fresh, overdue, hidden])
    expect(canRestart(moment(3_600_000, false, true), state)).toBe(false);
});

const build = (letter: string, sequence: number) => ({
  client: letter.repeat(32),
  sequence,
  commit: '',
});

test('only a different program is wanted, and an older one only after it stays', () => {
  const wants = createReleaseJudge(build('b', 5));
  expect(wants(build('b', 9))).toBe(false);
  expect(wants(build('c', 6))).toBe(true);
  expect(wants(build('a', 4))).toBe(false);
  expect(wants(build('a', 4))).toBe(false);
  expect(wants(build('b', 5))).toBe(false);
  expect([1, 2, 3].map(() => wants(build('a', 4)))).toEqual([
    false,
    false,
    true,
  ]);
});

test('a malformed release or page names nothing', () => {
  expect(parseRelease(build('a', 1))).toEqual(build('a', 1));
  for (const wrong of [
    null,
    'a',
    {},
    { ...build('a', 1), client: '<html>' },
    { ...build('a', 1), sequence: '1' },
    { ...build('a', 1), sequence: 1.5 },
    { client: 'a'.repeat(32), sequence: 1 },
  ])
    expect(parseRelease(wrong)).toBeUndefined();
  expect(parseRunningBuild('a'.repeat(32) + '.7')).toEqual({
    client: 'a'.repeat(32),
    sequence: 7,
  });
  for (const wrong of [null, undefined, '', 'a.7', 'a'.repeat(32)])
    expect(parseRunningBuild(wrong)).toBeUndefined();
});

test('a release that never arrives cannot make the app restart in a loop', () => {
  const stored = new Map<string, string>();
  let now = 1_000_000;
  const limit = createRestartLimit(
    {
      get: (key) => stored.get(key),
      set: (key, value) => void stored.set(key, value),
    },
    'update',
    () => now
  );
  let restarts = 0;
  for (let second = 0; second < 3_600; second += 1) {
    now += 1_000;
    if (!limit.allows('next')) continue;
    limit.record('next');
    restarts += 1;
  }
  expect(restarts).toBe(6);
  expect(limit.allows('another')).toBe(true);
});
