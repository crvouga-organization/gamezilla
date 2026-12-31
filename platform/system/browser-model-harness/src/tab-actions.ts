import { defineAction } from '@platform/test-runtime-shared/define-action';
import type { CatalogAction } from '@platform/test-runtime-shared/effect';
import { gen } from '@platform/test-runtime-shared/fast-check';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import fc from 'fast-check';
import type { Browser } from './browser';
import { noteMove } from './browser';
import type { LoadedPage, Tab, TabHost } from './browser-tabs';
import { AWAKE, AWAY, OPEN, tabsIn } from './browser-tabs';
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
export type Aim<W> = (world: W) => readonly number[];

const AIMED = 6;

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

export function aimedAt<W extends Pick<TabHost<LoadedPage>, 'tabs'>>(
  world: W,
  states: readonly TabState[],
  aim: Aim<W> = () => []
) {
  const tabs = tabsIn(world, states);
  const targets = aim(world).filter((at) => tabs.includes(at));
  const often = Array.from({ length: AIMED }, () => targets).flat();
  return {
    weight: Math.max(1, often.length),
    tab: fc.constantFrom(...tabs, ...often),
  };
}

export function tabAction<A extends LoadedPage, W extends World<A>>({
  name,
  weight = 1,
  on,
  aim,
  act,
}: {
  readonly name: string;
  readonly weight?: Weight<W>;
  readonly on: readonly TabState[];
  readonly aim?: Aim<W> | undefined;
  readonly act: (world: W, at: number) => void;
}): CatalogAction<W> {
  return defineAction<W, [number, number]>({
    name,
    weight: (world) => {
      const usual = typeof weight === 'number' ? weight : weight(world);
      return usual * aimedAt(world, on, aim).weight;
    },
    enabled: (world) => tabsIn(world, on).length > 0,
    sample: (world) => gen(fc.tuple(aimedAt(world, on, aim).tab, pause)),
    act: async (world, at, thenMs) => {
      act(world, at);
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
      const { troubles, people } = world.browser;
      for (const thread of busy(world)) {
        if (thread.isOver() || thread.busyFor() >= ms) continue;
        thread.keepBusy(ms);
        troubles.busyPeriods++;
        noteMove(people, world.session.ports.clock.now() + ms);
      }
      await world.session.advanceTime(thenMs);
    },
  });
}

function idleBeside<W extends Pick<TabHost<LoadedPage>, 'tabs'>>(
  world: W,
  aim: Aim<W> | undefined
): readonly number[] {
  const busy = aim?.(world) ?? [];
  if (busy.length === 0) return [];
  return tabsIn(world, OPEN).filter((at) => !busy.includes(at));
}

function onTheOthers<A extends LoadedPage, W extends World<A>>({
  aim,
  act,
  ...how
}: {
  readonly name: 'closeOtherTabs' | 'killOtherTabs';
  readonly weight: number;
  readonly aim: Aim<W> | undefined;
  readonly act: (world: W, at: number) => void;
}): CatalogAction<W> {
  return {
    ...tabAction<A, W>({
      ...how,
      on: OPEN,
      aim: (world) => idleBeside(world, aim),
      act: (world, stays) => {
        for (const { at } of world.tabs) if (at !== stays) act(world, at);
      },
    }),
    enabled: (world) => tabsIn(world, OPEN).length > 1,
  };
}

export function visitingActions<A extends LoadedPage, W extends World<A>>(
  aim?: Aim<W>
): readonly CatalogAction<W>[] {
  return [
    onTheOthers<A, W>({
      name: 'closeOtherTabs',
      weight: 6,
      aim,
      act: closeTab,
    }),
    tabAction<A, W>({
      name: 'openTab',
      on: ['closed'],
      weight: ({ tabs }) =>
        tabs.every(({ state }) => state === 'closed') ? 12 : 3,
      act: openTab,
    }),
    tabAction<A, W>({ name: 'closeTab', on: OPEN, aim, act: closeTab }),
    tabAction<A, W>({ name: 'reloadTab', on: ['shown'], aim, act: reloadTab }),
    tabAction<A, W>({
      name: 'hideTab',
      on: ['shown'],
      weight: 2,
      aim,
      act: hideTab,
    }),
    tabAction<A, W>({ name: 'leaveTab', on: ['shown'], aim, act: leaveTab }),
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
  gently: Gently = {},
  aim?: Aim<W>
): readonly CatalogAction<W>[] {
  const freeze = (name: 'freezeTab' | 'stopTimers') =>
    defineAction<W, [number, number]>({
      name,
      weight: name === 'freezeTab' ? 2 : 1,
      enabled: (world) =>
        (name === 'freezeTab' || world.browser.kind.announcesFreezing) &&
        tabsIn(world, AWAKE).length > 0,
      sample: (world) => gen(fc.tuple(aimedAt(world, AWAKE, aim).tab, pause)),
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
    tabAction<A, W>({
      name: 'killTab',
      on: OPEN,
      weight: 2,
      aim,
      act: killTab,
    }),
    onTheOthers<A, W>({
      name: 'killOtherTabs',
      weight: 4,
      aim,
      act: killTab,
    }),
    freeze('freezeTab'),
    freeze('stopTimers'),
    busyAction<W>('pageIsBusy', shownThreads),
  ];
}
