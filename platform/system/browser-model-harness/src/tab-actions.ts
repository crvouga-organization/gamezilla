import { defineAction } from '@platform/test-runtime-shared/define-action';
import type { CatalogAction } from '@platform/test-runtime-shared/effect';
import { gen } from '@platform/test-runtime-shared/fast-check';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import fc from 'fast-check';
import type { LoadedPage, Tab, TabHost } from './browser-tabs';
import { AWAKE, AWAY, OPEN } from './browser-tabs';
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
  readonly browser: { readonly kind: { readonly announcesFreezing: boolean } };
};
type Gently = { readonly hiddenMs?: number; readonly lastMessagesMs?: number };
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
  readonly act: (world: W) => void;
}): CatalogAction<W> {
  return defineAction<W, [number]>({
    ...how,
    sample: () => gen(fc.tuple(pause)),
    act: async (world, thenMs) => {
      how.act(world);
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

export function busyAction<W extends { readonly session: Session }>(
  name: string,
  busy: (world: W) => readonly { keepBusy: (ms: number) => void }[],
  weight = 1
): CatalogAction<W> {
  return defineAction<W, [number, number]>({
    name,
    weight,
    enabled: (world) => busy(world).length > 0,
    sample: () => gen(fc.tuple(pause, fc.constantFrom(...BUSY_MS))),
    act: async (world, thenMs, ms) => {
      for (const thread of busy(world)) thread.keepBusy(ms);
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

export function tabTroubles<A extends LoadedPage, W extends World<A>>(
  gently: Gently = {}
): readonly CatalogAction<W>[] {
  return [
    tabAction<A, W>({ name: 'killTab', on: OPEN, weight: 2, act: killTab }),
    tabAction<A, W>({
      name: 'freezeTab',
      on: AWAKE,
      weight: 2,
      act: (world, at) => freezeTab(world, at, gently),
    }),
    defineAction<W, [number, number]>({
      name: 'stopTimers',
      enabled: (world) =>
        world.browser.kind.announcesFreezing && tabsIn(world, AWAKE).length > 0,
      sample: (world) =>
        gen(fc.tuple(fc.constantFrom(...tabsIn(world, AWAKE)), pause)),
      act: async (world, at, thenMs) => {
        freezeTab(world, at, { ...gently, what: 'timers' });
        await world.session.advanceTime(thenMs);
      },
    }),
    busyAction<W>('pageIsBusy', ({ tabs }) =>
      tabs.flatMap(({ app, state }) =>
        app !== null && state === 'shown' ? [app.page.thread] : []
      )
    ),
  ];
}
