import { defineAction } from '@platform/test-runtime-shared/define-action';
import type { CatalogAction } from '@platform/test-runtime-shared/effect';
import { gen } from '@platform/test-runtime-shared/fast-check';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import fc from 'fast-check';
import type { Browser } from './browser';
import type { LoadedPage, Tab, TabHost } from './browser-tabs';
import { AWAKE, AWAY, OPEN } from './browser-tabs';
import type { BrowserThread } from './browser-thread';
import {
  closeTab,
  freezeTab,
  hideTab,
  killTab,
  leaveTab,
  openTab,
  reloadTab,
  showTab,
} from './tab-moves';

const PAUSES_MS = [0, 0, 1, 2, 3, 5, 8, 13, 40, 300, 2_000];
const BUSY_MS = [5, 60, 700, 4_000, 9_000];

export const LONGEST_PAUSE_MS = 2_000;
export const pause = fc.constantFrom(...PAUSES_MS);

type TabState = Tab<LoadedPage>['state'];
type World<A extends LoadedPage> = TabHost<A> & {
  readonly session: Session;
  readonly browser: Browser;
};
export type Gently = {
  readonly hiddenMs?: number;
  readonly lastMessagesMs?: number;
};
type Weight<W> = number | ((world: W) => number);

export function tabsIn(
  { tabs }: Pick<TabHost<LoadedPage>, 'tabs'>,
  states: readonly TabState[]
): readonly number[] {
  return tabs.flatMap(({ at, state }) => (states.includes(state) ? [at] : []));
}

export function browserAction<W extends { readonly session: Session }>(how: {
  readonly name: string;
  readonly weight?: Weight<W>;
  readonly enabled?: (world: W) => boolean;
  readonly act: (world: W, thenMs: number) => void;
}): CatalogAction<W> {
  return defineAction<W, [number]>({
    ...how,
    sample: () => gen(fc.tuple(pause)),
    act: async (world, thenMs) => {
      how.act(world, thenMs);
      await world.session.advanceTime(thenMs);
    },
  });
}

export function tabAction<A extends LoadedPage, W extends World<A>>(how: {
  readonly name: string;
  readonly weight?: Weight<W>;
  readonly on: readonly TabState[];
  readonly act: (world: W, at: number) => void;
}): CatalogAction<W> {
  return defineAction<W, [number, number]>({
    name: how.name,
    weight: how.weight ?? 1,
    enabled: (world) => tabsIn(world, how.on).length > 0,
    sample: (world) =>
      gen(fc.tuple(fc.constantFrom(...tabsIn(world, how.on)), pause)),
    act: async (world, at, thenMs) => {
      how.act(world, at);
      await world.session.advanceTime(thenMs);
    },
  });
}

export function busyAction<
  W extends { readonly session: Session; readonly browser: Browser },
>(
  name: string,
  busy: (world: W) => readonly BrowserThread[],
  weight = 1
): CatalogAction<W> {
  return defineAction<W, [number, number]>({
    name,
    weight,
    enabled: (world) => busy(world).length > 0,
    sample: () => gen(fc.tuple(pause, fc.constantFrom(...BUSY_MS))),
    act: async (world, thenMs, ms) => {
      for (const thread of busy(world)) {
        if (thread.isOver() || thread.busyFor() >= ms) continue;
        thread.keepBusy(ms);
        world.browser.troubles.busyPeriods++;
      }
      await world.session.advanceTime(thenMs);
    },
  });
}

export function visitingActions<
  A extends LoadedPage,
  W extends World<A>,
>(): readonly CatalogAction<W>[] {
  return [
    tabAction<A, W>({
      name: 'openTab',
      on: ['closed'],
      weight: ({ tabs }) =>
        tabs.every(({ state }) => state === 'closed') ? 12 : 3,
      act: openTab,
    }),
    tabAction<A, W>({ name: 'closeTab', on: OPEN, act: closeTab }),
    tabAction<A, W>({ name: 'reloadTab', on: ['shown'], act: reloadTab }),
    tabAction<A, W>({
      name: 'hideTab',
      on: ['shown'],
      weight: 2,
      act: hideTab,
    }),
    tabAction<A, W>({ name: 'leaveTab', on: ['shown'], act: leaveTab }),
    tabAction<A, W>({
      name: 'returnToTab',
      on: AWAY,
      weight: 3,
      act: showTab,
    }),
  ];
}

export function shownThreads({
  tabs,
}: Pick<TabHost<LoadedPage>, 'tabs'>): BrowserThread[] {
  return tabs.flatMap(({ app, state }) =>
    app !== null && state === 'shown' ? [app.page.thread] : []
  );
}

export function busyFault(browser: Browser, threads: readonly BrowserThread[]) {
  const choices = BUSY_MS.filter((ms) =>
    threads.some((thread) => !thread.isOver() && thread.busyFor() < ms)
  ).map((ms) => [0, ms]);
  return { choices, evidence: browser.troubles.busyPeriods };
}

export function tabTroubles<A extends LoadedPage, W extends World<A>>(
  gently: Gently = {}
): readonly CatalogAction<W>[] {
  const freeze = (name: 'freezeTab' | 'stopTimers') =>
    defineAction<W, [number, number]>({
      name,
      weight: name === 'freezeTab' ? 2 : 1,
      enabled: (world) =>
        (name === 'freezeTab' || world.browser.kind.announcesFreezing) &&
        tabsIn(world, AWAKE).length > 0,
      sample: (world) =>
        gen(fc.tuple(fc.constantFrom(...tabsIn(world, AWAKE)), pause)),
      act: async (world, at, thenMs) => {
        freezeTab(world, at, {
          ...gently,
          what: name === 'freezeTab' ? 'everything' : 'timers',
          onFrozen: () =>
            world.browser.troubles.recorder.visit(name, [at, thenMs], true),
        });
        await world.session.advanceTime(thenMs);
      },
    });
  return [
    tabAction<A, W>({ name: 'killTab', on: OPEN, weight: 2, act: killTab }),
    freeze('freezeTab'),
    freeze('stopTimers'),
    busyAction<W>('pageIsBusy', shownThreads),
  ];
}
