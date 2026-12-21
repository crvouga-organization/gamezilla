import { describe, expect, test } from 'bun:test';
import { joinViaLink } from '@libs/spaces-harness-ts/space-actions';
import {
  SPACE_WAIT_MS,
  waitActiveSpace,
  waitSpaceOutcome,
} from '@libs/spaces-harness-ts/space-ui';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { fakeProductHarness } from './fake-product-harness';

function linkOpening(loadingPolls: number) {
  let polls = 0;
  const shown = (): ReadonlySet<string> =>
    polls < loadingPolls
      ? new Set([Handles.spaceClose, Handles.spaceLoading])
      : new Set([Handles.spaceJoin]);
  const ui = {
    get: (handle: string) => ({
      isVisible: () => Promise.resolve(shown().has(handle)),
    }),
  };
  return fakeProductHarness({
    actors: new Map([['bob', { ui }]]),
    session: {
      scheduler: { virtual: true, starvedAdvances: () => 0 },
      advanceTime: () => {
        polls += 1;
        return Promise.resolve();
      },
      waitForIdle: () => Promise.resolve(),
    },
  });
}

describe('a space link settles on what the person can do there', () => {
  // regression: space-loading-shell-reads-as-inside
  test("the loading shell's bar is not being inside the space", async () => {
    expect(await waitSpaceOutcome(linkOpening(3), 'bob', 'the link')).toBe(
      Handles.spaceJoin
    );
  });
});

function liveLinkOpening(shellReads: number, openingPolls: number) {
  let reads = 0;
  let polls = 0;
  let joined = false;
  const taps: string[] = [];
  const shown = (): ReadonlySet<string> => {
    if (joined) return new Set([Handles.spaceActive, Handles.spaceClose]);
    if (reads <= shellReads)
      return new Set([Handles.spaceClose, Handles.spaceLoading]);
    if (polls < openingPolls) return new Set();
    return new Set([Handles.spaceJoin]);
  };
  const ui = {
    get: (handle: string) => ({
      isVisible: () => {
        reads += 1;
        return Promise.resolve(shown().has(handle));
      },
      expect: { hidden: () => Promise.resolve() },
      tap: () => {
        taps.push(handle);
        if (handle === Handles.spaceJoin) joined = true;
        return Promise.resolve();
      },
    }),
  };
  const s = fakeProductHarness({
    actors: new Map([['bob', { ui, openLink: () => Promise.resolve() }]]),
    session: {
      ports: { ui: { kind: 'solid-dom' } },
      scheduler: { virtual: true, starvedAdvances: () => 0 },
      advanceTime: () => {
        polls += 1;
        return Promise.resolve();
      },
      waitForIdle: () => Promise.resolve(),
    },
  });
  return { s, taps };
}

describe('a live page changes between two looks at it', () => {
  // regression: space-loading-shell-gone-between-reads
  test('a loading shell that gives way between reads is not being inside', async () => {
    const { s } = liveLinkOpening(2, 3);
    expect(await waitSpaceOutcome(s, 'bob', 'the link')).toBe(
      Handles.spaceJoin
    );
  });

  // regression: space-link-join-skipped-mid-opening
  test('joining from a link presses Join once the prompt has opened', async () => {
    const { s, taps } = liveLinkOpening(2, 3);
    await Promise.resolve(joinViaLink.act(s, 'bob', '/space/a'));
    expect(taps).toEqual([Handles.spaceJoin]);
  });
});

function coldSpace(stuck: boolean) {
  let elapsed = 0;
  let booted = false;
  const deadlines: number[] = [];
  const visible = (handle: string) => {
    if (elapsed === 0) return false;
    if (!booted) return handle === Handles.bootLoading;
    if (handle === Handles.spaceLoading) return elapsed < 300;
    return handle === Handles.spaceActive;
  };
  const ui = {
    get: (handle: string) => ({
      isVisible: () => Promise.resolve(visible(handle)),
      expect: {
        hidden: (options: { timeoutMs: number }) =>
          new Promise<void>((resolve) => {
            expect(handle).toBe(Handles.bootLoading);
            deadlines.push(options.timeoutMs);
            if (stuck) throw new Error('space route did not load');
            booted = true;

            resolve();
          }),
      },
    }),
  };
  const s = fakeProductHarness({
    actors: new Map([['bob', { ui }]]),
    session: {
      scheduler: { virtual: true, starvedAdvances: () => 0 },
      advanceTime: (ms: number) =>
        new Promise<void>((resolve) => {
          if (elapsed > 0 && !booted)
            throw new Error('advanced past a deferred route');
          elapsed += ms;

          resolve();
        }),
      waitForIdle: () => Promise.resolve(),
    },
  });
  return { s, elapsed: () => elapsed, deadlines };
}

test('a cold space waits for the route and then for the active room to finish loading', async () => {
  const host = coldSpace(false);
  await waitActiveSpace(host.s, 'bob');
  expect(host.deadlines).toEqual([SPACE_WAIT_MS - 100]);
  expect(host.elapsed()).toBe(300);
});

test('a stuck route fails the original space wait without restarting it', async () => {
  const host = coldSpace(true);
  await expect(waitActiveSpace(host.s, 'bob')).rejects.toThrow(
    'space route did not load'
  );
  expect(host.deadlines).toEqual([SPACE_WAIT_MS - 100]);
});
