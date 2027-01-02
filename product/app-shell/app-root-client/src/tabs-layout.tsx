import { whenForegroundIdle } from '@platform/clock-client/display-refresh';
import {
  afterPaint,
  useOptionalFramePort,
  useTimers,
} from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import {
  normalizePath,
  usePathname,
  useRouter,
} from '@platform/ui-semantic-client/semantic-navigation';
import {
  Destinations,
  PrimaryJourney,
  useDestinations,
} from '@platform/ui-semantic-client/semantic-section';
import { useLocalDbReady } from '@product/app-env-client/local-db-ready-context';
import type { SubRoute } from '@product/app-module-client/client';
import { OpeningStep } from '@product/ui-shell-client/opening';
import type { RouteSectionProps } from '@solidjs/router';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  createMemo,
  createSignal,
  For,
  Loading,
  onCleanup,
  Show,
  useContext,
} from 'solid-js';
import { useAppSubs } from './app-subs-context';
import { AppTabBar } from './app-tab-bar';
import { DeferredSettings } from './more';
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
  createSteadyEffect(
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

function TabDeckDocks(props: { readonly shown: boolean }): JSX.Element {
  const pathname = usePathname();
  const router = useRouter();
  const subs = useAppSubs();
  const dbReady = useLocalDbReady();
  const docks = (): JSX.Element => (
    <>
      <Show when={props.shown && dbReady()}>
        <For each={subs.tabsDocks}>
          {(Dock) => (
            <Loading fallback={null}>
              <Dock />
            </Loading>
          )}
        </For>
      </Show>
      <Show when={props.shown}>
        <For each={subs.tabsDockPlaces}>{(Place) => <Place />}</For>
      </Show>
    </>
  );
  return (
    <AppTabBar
      pathname={pathname()}
      ongoing={<OpeningStep afterReveal>{docks()}</OpeningStep>}
      onSelect={(tab) => {
        if (pathname() !== tab.href) router.push(tab.href);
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
      navigation={<TabDeckDocks shown={routes.active() !== undefined} />}
    />
  );
}

const PROFILE_EDIT_CLUSTER: ReadonlySet<string> = new Set([
  '/profile/edit',
  '/profile/avatar',
  '/profile/details',
  '/profile/handle',
  '/profile/privacy',
  '/profile/social-privacy',
]);

function useIdleWarm(
  when: Accessor<boolean>,
  delayMs: number
): Accessor<boolean> {
  const timers = useTimers();
  const [warm, setWarm] = createSignal(false);
  createSteadyEffect(when, (active) => {
    if (!active) {
      setWarm(false);
      return undefined;
    }
    let stop = (): void => undefined;
    const handle = timers.setTimeout(() => {
      stop = whenForegroundIdle(() => setWarm(true));
    }, delayMs);
    return () => {
      timers.clearTimeout(handle);
      stop();
    };
  });
  return warm;
}

function PaintedRetainedMorePane(props: {
  readonly atMore: Accessor<boolean>;
  readonly screen: () => JSX.Element;
}): JSX.Element {
  const frame = useOptionalFramePort();
  const timers = useTimers();
  const waitsForPaint = frame?.synchronizedWithPaint === true;
  const [painted, setPainted] = createSignal(!waitsForPaint);
  if (waitsForPaint)
    onCleanup(afterPaint(frame, timers, () => setPainted(true)));
  return (
    <Show when={props.atMore() || painted()}>
      <PrimaryJourney
        purpose="retained-pane"
        paneId="/more"
        active={props.atMore}
      >
        <OpeningRoute path="/more" screen={props.screen} />
      </PrimaryJourney>
    </Show>
  );
}

function RetainedMoreHub(props: {
  readonly screen: () => JSX.Element;
}): JSX.Element {
  const pathname = usePathname();
  const inMore = () =>
    pathname() === '/more' || pathname().startsWith('/more/');
  const atMore = () => pathname() === '/more';
  const retained = createMemo<boolean>((was) => was === true || inMore());
  return (
    <Show when={retained()}>
      <PaintedRetainedMorePane atMore={atMore} screen={props.screen} />
    </Show>
  );
}

function RetainedProfileEditHub(props: {
  readonly canPrewarm: Accessor<boolean>;
}): JSX.Element {
  const pathname = usePathname();
  const subs = useAppSubs();
  const route = createMemo(() =>
    subs.routes.find((entry) => normalizePath(entry.path) === '/profile/edit')
  );
  const idle = useIdleWarm(
    () => props.canPrewarm() && pathname() === '/profile',
    1200
  );
  const retained = createMemo<boolean>((was) => {
    const path = pathname();
    if (path === '/profile') return was === true || idle();
    if (!PROFILE_EDIT_CLUSTER.has(path)) return false;
    return was === true || path === '/profile/edit';
  });
  const atEdit = () => pathname() === '/profile/edit';
  return (
    <Show when={retained() ? route() : undefined} keyed>
      {(entry) => (
        <PrimaryJourney
          purpose="retained-pane"
          paneId="/profile/edit"
          active={atEdit}
        >
          <OpeningRoute path={entry.path} screen={entry.component} />
        </PrimaryJourney>
      )}
    </Show>
  );
}

export function PersistentTabDeck(props: {
  readonly prewarmReady: Accessor<boolean>;
  readonly settings?: (() => JSX.Element) | undefined;
  readonly children: JSX.Element;
}): JSX.Element {
  const subs = useAppSubs();
  const hasProfileEdit = createMemo(() =>
    subs.routes.some((entry) => normalizePath(entry.path) === '/profile/edit')
  );
  const retainedPaths = createMemo(() =>
    hasProfileEdit() ? ['/more', '/profile/edit'] : ['/more']
  );
  const modalPaths = createMemo(() =>
    subs.routes
      .filter((entry) => entry.presentation === 'modal')
      .map((entry) => entry.path)
  );
  const canPrewarmHubs = () => props.prewarmReady() && hasProfileEdit();
  return (
    <PersistentTabDeckContext value={true}>
      <PrimaryJourney
        destinations={subs.routes.filter((entry) => entry.tab === true)}
        retained={retainedPaths()}
        modals={modalPaths()}
        primary={<TabDeckSurface prewarmReady={() => props.prewarmReady()} />}
      >
        <RetainedMoreHub screen={props.settings ?? DeferredSettings} />
        <RetainedProfileEditHub canPrewarm={canPrewarmHubs} />
        <OpeningStep afterReveal>{props.children}</OpeningStep>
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
