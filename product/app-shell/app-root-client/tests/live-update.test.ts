import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createControllableLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import {
  canRestart,
  isPlaying,
  keepAppCurrent,
  type RestartOutcome,
  type StagedUpdate,
} from '@product/app-root-client/live-update';
import {
  createReleaseJudge,
  parsePublishedPage,
  parseRelease,
  parseRunningBuild,
} from '@product/app-root-client/release-signal';
import { createRestartLimit } from '@product/app-root-client/restart-limit';

async function settled() {
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
}

function openApp(worksInBackground = true, restartsUnseen = false) {
  const time = createHarnessClock();
  const device = createControllableLifecycle();
  const restarts: string[] = [];
  const outcomes: RestartOutcome[] = [];
  const release: { id: string | undefined } = { id: undefined };
  const state = {
    release,
    finds: 0,
    restarts,
    ...{ lastTouch: 0, now: 0 },
    busy: false,
    draft: false,
    crashed: false,
    broken: false,
    playing: false,
    outcomes,
  };
  const app = keepAppCurrent({
    timers: time.timers,
    now: () => state.now,
    lifecycle: device.lifecycle,
    moment: {
      idleMs: () => state.now - state.lastTouch,
      isBusy: () => state.busy,
      wouldLose: () => state.draft,
      isBroken: () => state.crashed,
    },
    worksInBackground,
    restartsUnseen,
    onPlaying: (playing) => {
      state.playing = playing;
    },
    find: async (): Promise<StagedUpdate | undefined> => {
      state.finds += 1;
      const { id } = state.release;
      return id === undefined
        ? undefined
        : {
            id,
            apply: async () => {
              const outcome = state.outcomes.shift() ?? 'restarting';
              if (outcome !== 'restarting') return outcome;
              state.restarts.push(id);
              if (state.broken) throw new Error('refused');
              return outcome;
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

const MINUTES = 60;

test('a page out of sight restarts into a release within seconds', async () => {
  const { state, wait, device } = openApp();
  device.setForeground(false);
  await wait(60);
  expect(state.restarts).toEqual([]);
  state.release.id = 'next';
  await wait(11);
  expect(state.restarts).toEqual(['next']);
});

test('a glance at another page never costs the one left open', async () => {
  const { state, wait, device } = openApp();
  state.release.id = 'next';
  await wait(15, true);
  device.setForeground(false);
  await wait(4);
  expect(state.restarts).toEqual([]);
  device.setForeground(true);
  await wait(15, true);
  expect(state.restarts).toEqual([]);
  device.setForeground(false);
  await wait(5);
  expect(state.restarts).toEqual(['next']);
});

test('a page in sight restarts only once nobody has touched it for five minutes', async () => {
  const { state, wait } = openApp();
  state.release.id = 'next';
  await wait(10 * MINUTES, true);
  expect(state.restarts).toEqual([]);
  await wait(5 * MINUTES - 1);
  expect(state.restarts).toEqual([]);
  await wait(1);
  expect(state.restarts).toEqual(['next']);
});

test('a restart nobody can see needs one untouched minute', async () => {
  const { state, wait } = openApp(true, true);
  state.release.id = 'next';
  await wait(2 * MINUTES, true);
  await wait(MINUTES - 1);
  expect(state.restarts).toEqual([]);
  await wait(1);
  expect(state.restarts).toEqual(['next']);
});

async function sleepThrough(
  minutes: number,
  restartsUnseen = true,
  busy = false
) {
  const app = openApp(true, restartsUnseen);
  await settled();
  app.state.busy = busy;
  app.device.setForeground(false);
  app.state.now += minutes * 60_000;
  app.state.release.id = 'next';
  app.device.setForeground(true);
  return app;
}

test('a page the browser froze restarts on return, before anyone touches it', async () => {
  const back = await sleepThrough(10);
  await back.wait(1);
  expect(back.state.restarts).toEqual(['next']);
  const match = await sleepThrough(31, true, true);
  await match.wait(1);
  expect(match.state.restarts).toEqual(['next']);
});

test('a return is left alone once touched, when short, in a match or if the restart would show', async () => {
  for (const app of [
    await sleepThrough(0.5),
    await sleepThrough(10, false),
    await sleepThrough(29, true, true),
  ]) {
    await app.wait(20);
    expect(app.state.restarts).toEqual([]);
  }
  const touched = await sleepThrough(10);
  touched.state.lastTouch = touched.state.now + 1;
  await touched.wait(20);
  expect(touched.state.restarts).toEqual([]);
});

test('a match is left alone in sight and out of sight, until it is abandoned', async () => {
  const { state, wait, device } = openApp();
  state.busy = true;
  state.release.id = 'next';
  await wait(10 * MINUTES);
  expect(state.playing).toBe(true);
  device.setForeground(false);
  await wait(20 * MINUTES - 1);
  expect(state.restarts).toEqual([]);
  await wait(1);
  expect(state.playing).toBe(false);
  expect(state.restarts).toEqual(['next']);
});

test('a crashed app restarts into the release that may repair it at once', async () => {
  const { state, wait } = openApp();
  state.busy = true;
  await wait(20, true);
  state.crashed = true;
  expect(state.restarts).toEqual([]);
  state.release.id = 'repair';
  await wait(11, true);
  expect(state.restarts).toEqual(['repair']);
});

test('a restart called off is offered again at the next quiet moment', async () => {
  const { state, wait, device } = openApp();
  state.outcomes.push('interrupted', 'interrupted');
  device.setForeground(false);
  state.release.id = 'next';
  await wait(13);
  expect(state.restarts).toEqual(['next']);
});

test('a newer release replaces one still waiting', async () => {
  const { state, wait, device } = openApp();
  state.release.id = 'second';
  await wait(20, true);
  state.release.id = 'third';
  await wait(11, true);
  device.setForeground(false);
  await wait(10);
  expect(state.restarts).toEqual(['third']);
});

test('a withdrawn release is dropped', async () => {
  const { state, wait, device } = openApp();
  state.release.id = 'bad';
  await wait(20, true);
  state.release.id = undefined;
  await wait(11, true);
  device.setForeground(false);
  await wait(60);
  expect(state.restarts).toEqual([]);
});

test('a phone leaves background work to its own updater and is not restarted on return', async () => {
  const { state, wait, device } = openApp(false);
  await wait(1);
  device.setForeground(false);
  state.release.id = 'next';
  const before = state.finds;
  await wait(10 * MINUTES);
  expect(state.finds).toBe(before);
  device.setForeground(true);
  await settled();
  expect(state.finds).toBe(before + 1);
  await wait(60);
  expect(state.restarts).toEqual([]);
});

test('a phone says it is playing before any release is found', async () => {
  const { state, wait } = openApp(false);
  await wait(1);
  expect(state.playing).toBe(false);
  state.busy = true;
  await wait(1);
  expect(state.playing).toBe(true);
  state.busy = false;
  await wait(1);
  expect(state.playing).toBe(false);
});

test('an offline app neither checks nor restarts until the network returns', async () => {
  const { state, wait, device } = openApp();
  await wait(1);
  device.setForeground(false);
  await wait(10);
  device.setOnline(false);
  state.release.id = 'next';
  const before = state.finds;
  await wait(60);
  expect(state.finds).toBe(before);
  device.setOnline(true);
  await wait(1);
  expect(state.restarts).toEqual(['next']);
});

// regression: old-files-after-a-release-held-updates-back
test('a release still spreading over the servers is asked for again within seconds', async () => {
  const { state, wait, device } = openApp();
  device.setForeground(false);
  await wait(10);
  state.outcomes.push('early', 'early');
  state.release.id = 'next';
  await wait(10);
  expect(state.outcomes).toHaveLength(1);
  await wait(6);
  expect(state.restarts).toEqual(['next']);
});

test('a failed restart does not hold back the release after it', async () => {
  const { state, wait, device } = openApp();
  device.setForeground(false);
  await wait(10);
  state.broken = true;
  state.release.id = 'bad';
  await wait(11);
  state.broken = false;
  state.release.id = 'good';
  await wait(11);
  expect(state.restarts).toEqual(['bad', 'good']);
});

test('a restart that fails is tried again a minute later, not every second', async () => {
  const { state, wait, device } = openApp();
  device.setForeground(false);
  await wait(10);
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

test('unsent words hold a restart for as long as they are there', () => {
  const moment = (loses: boolean, broken = false) => ({
    idleMs: () => 24 * 3_600_000,
    isBusy: () => false,
    wouldLose: () => loses,
    isBroken: () => broken,
  });
  for (const away of [undefined, 24 * 3_600_000]) {
    expect(canRestart(moment(false), away)).toBe(true);
    expect(canRestart(moment(true), away)).toBe(false);
    expect(canRestart(moment(true, true), away)).toBe(false);
  }
  expect(isPlaying(moment(false))).toBe(false);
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
  const page = (content: string) =>
    `<head><meta name="client-build" content="${content}"></head>`;
  expect(parsePublishedPage(page('a'.repeat(32) + '.7'))?.sequence).toBe(7);
  for (const wrong of ['', '<head></head>', page('later')])
    expect(parsePublishedPage(wrong)).toBeUndefined();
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
  expect(limit.isFirst('next')).toBe(false);
  expect(limit.isFirst('another')).toBe(true);
  expect(limit.allows('another')).toBe(true);
});
