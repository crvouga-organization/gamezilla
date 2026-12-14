import type { SubRoute } from '@libs/sub-client-ts/client';
import { useTimers } from '@pkgs/clock-client-ts/solid';
import {
  normalizePath,
  usePathname,
  useRouter,
} from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import {
  Destinations,
  PrimaryJourney,
  useDestinations,
} from '@pkgs/ui-semantic-client-ts/semantic-section';
import { OpeningStage } from '@pkgs/ui-shell-client-ts/opening';
import type { RouteSectionProps } from '@solidjs/router';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  createEffect,
  For,
  Loading,
  Show,
  useContext,
} from 'solid-js';
import { useAppSubs } from './app-subs-context';
import { AppTabBar } from './app-tab-bar';
import { OpeningRoute } from './opening-route';
import {
  assertKeepAliveDeckInvariants,
  assertTabSwitchSyncBudget,
  createRenderStormGuard,
  monotonicPerfNow,
  scheduleTabSwitchFrameCheck,
} from './perf-assertions';

const PersistentTabDeckContext = createContext<boolean>(false);

function useTabDeckPerfAssertions(args: {
  readonly pathname: () => string;
  readonly mountedTabs: () => readonly SubRoute[];
  readonly totalTabRoutes: number;
}): void {
  const timers = useTimers();
  const guardRenderStorm = createRenderStormGuard('TabsLayout');
  let previousMountedCount = 0;
  let previousPath: string | null = null;
  createEffect(
    () => ({ path: args.pathname(), mounted: args.mountedTabs() }),
    ({ path, mounted }) => {
      const startedAt = monotonicPerfNow();
      const activeCount = mounted.filter(
        (entry) => normalizePath(entry.path) === path
      ).length;
      assertKeepAliveDeckInvariants({
        mountedCount: mounted.length,
        previousMountedCount,
        totalTabRoutes: args.totalTabRoutes,
        activeCount,
        pathname: path,
      });
      previousMountedCount = mounted.length;
      guardRenderStorm();
      const switched =
        activeCount === 1 && previousPath !== null && previousPath !== path;
      previousPath = activeCount === 1 ? path : null;
      if (!switched) return undefined;
      assertTabSwitchSyncBudget(startedAt, path);
      return scheduleTabSwitchFrameCheck(startedAt, path, timers);
    }
  );
}

function scrollActiveTabToTop(): void {
  if (typeof document === 'undefined') return;
  const panes = document.querySelectorAll<HTMLElement>(
    '[data-tab-active="true"]'
  );
  for (const pane of panes) {
    if (pane.dataset['tabPane'] === '__tabs__') continue;
    const scrollers = pane.querySelectorAll<HTMLElement>(
      '.scroll, [data-component="VirtualList"]'
    );
    for (const scroller of scrollers) {
      if (scroller.scrollTop <= 0) continue;
      if (typeof scroller.scrollTo === 'function')
        scroller.scrollTo({ top: 0, behavior: 'smooth' });
      else scroller.scrollTop = 0;
    }
  }
}

function TabDeckDocks(props: { readonly shown: boolean }): JSX.Element {
  const pathname = usePathname();
  const router = useRouter();
  const subs = useAppSubs();
  const docks = (): JSX.Element => (
    <Show when={props.shown}>
      <Loading fallback={null}>
        <For each={subs.tabsDocks}>{(Dock) => <Dock />}</For>
      </Loading>
    </Show>
  );
  return (
    <AppTabBar
      pathname={pathname()}
      ongoing={docks()}
      onSelect={(tab) => {
        if (pathname() !== tab.href) router.push(tab.href);
        else scrollActiveTabToTop();
      }}
    />
  );
}

function TabDeckSurface(props: {
  readonly prewarmReady: Accessor<boolean>;
  readonly fallbackChildren?: (() => JSX.Element) | undefined;
}): JSX.Element {
  const pathname = usePathname();
  const subs = useAppSubs();
  const tabRoutes = subs.routes.filter((entry) => entry.tab === true);
  const routes = useDestinations(tabRoutes, () => props.prewarmReady());
  useTabDeckPerfAssertions({
    pathname,
    mountedTabs: routes.mounted,
    totalTabRoutes: tabRoutes.length,
  });
  return (
    <Destinations
      routes={routes}
      open={(route) => (
        <OpeningRoute path={route.path} screen={route.component} />
      )}
      fallback={props.fallbackChildren?.()}
      navigation={
        <OpeningStage>
          <TabDeckDocks shown={routes.active() !== undefined} />
        </OpeningStage>
      }
    />
  );
}

export function PersistentTabDeck(props: {
  readonly prewarmReady: Accessor<boolean>;
  readonly children: JSX.Element;
}): JSX.Element {
  const subs = useAppSubs();
  return (
    <PersistentTabDeckContext value={true}>
      <PrimaryJourney
        destinations={subs.routes.filter((entry) => entry.tab === true)}
        primary={<TabDeckSurface prewarmReady={() => props.prewarmReady()} />}
      >
        {props.children}
      </PrimaryJourney>
    </PersistentTabDeckContext>
  );
}

export function TabsLayout(props: RouteSectionProps): JSX.Element {
  const inPersistentDeck = useContext(PersistentTabDeckContext);
  return (
    <Show when={!inPersistentDeck}>
      <TabDeckSurface
        prewarmReady={() => false}
        fallbackChildren={() => props.children}
      />
    </Show>
  );
}
