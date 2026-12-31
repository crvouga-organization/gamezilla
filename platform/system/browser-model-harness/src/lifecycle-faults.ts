import type {
  FaultSite,
  FaultSites,
} from '@platform/test-runtime-shared/fault-sites';
import type { Browser } from './browser';
import type { LoadedPage, TabHost } from './browser-tabs';
import { AWAKE, OPEN, tabsIn } from './browser-tabs';
import {
  busyFault,
  type Gently,
  LONGEST_PAUSE_MS,
  shownThreads,
} from './tab-actions';

type Pages = Pick<TabHost<LoadedPage>, 'tabs'> & { readonly browser: Browser };

export function tabFaults(world: Pages) {
  const open = tabsIn(world, OPEN);
  const choices = open.map((at) => [at, 0]);
  return {
    killTab: { choices, evidence: open.length },
    killOtherTabs: {
      choices: open.length > 1 ? choices : [],
      evidence: open.length,
    },
    endBrowser: {
      choices: open.length > 0 ? [[0]] : [],
      evidence: open.length,
    },
    pageIsBusy: busyFault(world.browser, shownThreads(world)),
  };
}

function freezes(
  world: Pages,
  gently: Gently,
  placement: 'initial' | 'after'
): FaultSite[] {
  const pause = (gently.hiddenMs ?? 0) + (gently.lastMessagesMs ?? 0);
  return tabsIn(world, AWAKE).flatMap((at) => {
    const thread = world.tabs[at]?.app?.page.thread;
    if (!thread || thread.isOver()) return [];
    const thenMs = thread.busyFor() + pause;
    return thenMs > LONGEST_PAUSE_MS ? [] : [{ args: [at, thenMs], placement }];
  });
}

export function watchBrowserEffects(
  actions: (browser: Browser) => readonly string[],
  gently: Gently = {}
) {
  return (world: Pages, _step: unknown, initial: boolean) => {
    const { kind, troubles } = world.browser;
    const before = initial ? freezes(world, gently, 'initial') : [];
    const finish = troubles.recorder.watch(
      'freezeTab',
      'stopTimers',
      ...actions(world.browser)
    );
    return (): FaultSites => {
      const sites = finish();
      const choices = [...before, ...freezes(world, gently, 'after')];
      return {
        ...sites,
        freezeTab: [...choices, ...(sites['freezeTab'] ?? [])],
        stopTimers: kind.announcesFreezing
          ? [...choices, ...(sites['stopTimers'] ?? [])]
          : [],
      };
    };
  };
}
