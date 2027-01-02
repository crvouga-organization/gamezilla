import { expect, test } from 'bun:test';
import { createKeptPlace } from '@product/app-root-client/kept-place';
import {
  createBackgroundHold,
  createMobileUpdateFinder,
} from '@product/app-root-client/mobile-live-updates';

const OWN = 'a'.repeat(40);
const NEXT = 'b'.repeat(40);
const release = (commit: string) => ({
  client: 'c'.repeat(32),
  sequence: 1,
  commit,
});

function phone() {
  const state: {
    time: number;
    checks: number;
    published: ReturnType<typeof release> | undefined;
    next: { id: string; status: string } | null;
    restarts: number;
  } = {
    time: 0,
    checks: 0,
    published: release(OWN),
    next: null,
    restarts: 0,
  };
  const find = createMobileUpdateFinder({
    commit: OWN,
    now: () => state.time,
    release: async () => {
      if (!state.published) throw new TypeError('unreachable');
      return state.published;
    },
    updater: {
      check: async () => {
        state.checks += 1;
      },
      next: async () => state.next,
      restart: async () => {
        state.restarts += 1;
      },
      hold: async () => undefined,
      release: async () => undefined,
    },
  });
  const pollUntil = async (endMs: number) => {
    const polls = Math.ceil((endMs - state.time) / 10_000);
    for (let poll = 0; poll < polls; poll += 1) {
      await find(undefined);
      state.time += 10_000;
    }
  };
  return { state, find: () => find(undefined), pollUntil };
}

test('a current phone asks the native updater once, then only now and then', async () => {
  const { state, find, pollUntil } = phone();
  await pollUntil(300_000);
  expect(state.checks).toBe(1);
  await find();
  expect(state.checks).toBe(2);
});

test('a new release is asked for until its archive arrives', async () => {
  const { state, find } = phone();
  await find();
  state.published = release(NEXT);
  for (let poll = 0; poll < 3; poll += 1) {
    state.time += 10_000;
    expect(await find()).toBeUndefined();
  }
  expect(state.checks).toBe(4);
  state.next = { id: 'bundle', status: 'pending' };
  const staged = await find();
  expect(staged?.id).toBe('bundle');
  expect(await staged?.apply(() => false)).toBe('interrupted');
  expect(state.restarts).toBe(0);
  expect(await staged?.apply(() => true)).toBe('restarting');
  expect(state.restarts).toBe(1);
});

test('a release without a phone update stops being asked for', async () => {
  const { state, pollUntil } = phone();
  state.published = release(NEXT);
  await pollUntil(180_000);
  const asked = state.checks;
  await pollUntil(290_000);
  expect(state.checks).toBe(asked);
});

test('an unreadable release file leaves the slow check working', async () => {
  const { state, find } = phone();
  state.published = undefined;
  await find();
  state.time = 300_000;
  await find();
  expect(state.checks).toBe(2);
});

test('a bundle that failed to start is never restarted into', async () => {
  const { state, find } = phone();
  state.next = { id: 'bundle', status: 'error' };
  expect(await find()).toBeUndefined();
});

test('the place people were at is used for one start from the first screen', () => {
  const stored = new Map<string, string>();
  const place = createKeptPlace(
    {
      get: (key) => stored.get(key),
      set: (key, value) => void stored.set(key, value),
      remove: (key) => void stored.delete(key),
    },
    'place'
  );
  const home = { pathname: '/', search: '', hash: '' };
  const match = { pathname: '/space/1', search: '?game=chess', hash: '#a' };
  place.keep(match);
  expect(place.take(home)).toBe('/space/1?game=chess#a');
  expect(place.take(home)).toBeUndefined();
  place.keep(match);
  expect(place.take({ ...home, pathname: '/more' })).toBeUndefined();
  place.keep({ ...home, pathname: '//elsewhere.test' });
  expect(place.take(home)).toBeUndefined();
});

const settled = async () => {
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
};

test('the phone holds its own updater only while someone plays', async () => {
  const said: string[] = [];
  let refuses = false;
  const say = (word: string) => async () => {
    said.push(word);
    if (refuses) throw new Error('not reached');
  };
  const report = createBackgroundHold({
    hold: say('hold'),
    release: say('release'),
  });
  for (const isPlaying of [false, true, true, false, false]) report(isPlaying);
  expect(said).toEqual(['release', 'hold', 'release']);
  refuses = true;
  report(true);
  await settled();
  refuses = false;
  report(true);
  expect(said.slice(3)).toEqual(['hold', 'hold']);
});
