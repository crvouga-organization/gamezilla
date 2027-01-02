import {
  afterPaint,
  type FramePort,
  isInPostPaintTurn,
  useOptionalFramePort,
  useOptionalTimers,
} from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import type { Timers } from '@platform/clock-shared/types';
import type { Href, HrefObject } from '@platform/ui-shared/href';
import { hrefToPath, normalizePath } from '@platform/ui-shared/href';
import type { BeforeLeaveEventArgs } from '@solidjs/router';
import {
  useBeforeLeave,
  useLocation,
  useNavigate,
  useParams,
  useRouteMatches,
  useSearchParams,
} from '@solidjs/router';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  createMemo,
  createSignal,
  onCleanup,
  untrack,
  useContext,
} from 'solid-js';
import {
  createNavigationTransitionRuntime,
  NavigationTransitionProvider,
  type NavigationTransitionRuntime,
} from '../navigation-transition';
import {
  PendingNavigationProvider,
  useConfirmNavigation,
  usePendingNavigation,
} from '../pending-navigation';
import {
  createScrollMemory,
  REMEMBERED_SCREEN_SCROLLS,
  ScreenKeyContext,
  type ScrollMemory,
  ScrollMemoryContext,
} from '../scroll';

import {
  armDeviceBackBuffer,
  DeviceBackContext,
  prepareDeviceBack,
} from './device-back';

export type {
  NavigationDirection,
  NavigationSwipeState,
  NavigationTransitionController,
} from '../navigation-transition';
export { useDeviceBack } from './device-back';

export type AppRouter = {
  push: (href: Href | HrefObject) => void;
  replace: (href: Href | HrefObject) => void;
  back: () => void;
  canGoBack: () => boolean;
  readonly currentHref?: () => string;
};

const AppRouterContext = createContext<AppRouter | null>(null);
function screenKeyAt(address: {
  readonly pathname: string;
  readonly search: string;
}): string {
  return `${normalizePath(address.pathname)}${address.search}`;
}

function screenKeyOf(path: string): string {
  return path.split('#')[0] ?? path;
}

type NavigationStateStore = {
  readonly read: (key: string) => string | undefined;
  readonly write: (key: string, value: string | undefined) => void;
};

const NavigationStateContext = createContext<NavigationStateStore | null>(null);

export type NavigationState = {
  readonly value: Accessor<string | undefined>;
  readonly set: (value: string | undefined) => void;
};

export function useNavigationState(key: string): NavigationState {
  const store = useContext(NavigationStateContext);
  const [held, setHeld] = createSignal<string | undefined>(undefined);
  if (store === null) return { value: held, set: setHeld };
  return {
    value: () => store.read(key),
    set: (next) => store.write(key, next),
  };
}

function createAddressNavigationState(
  address: {
    readonly pathname: string;
    readonly search: string;
    readonly hash: string;
  },
  go: (to: string, options: { replace: boolean; scroll: boolean }) => void,
  scrollMemory: ScrollMemory
): NavigationStateStore {
  let pendingSearch: string | null = null;
  createSteadyEffect(
    () => address.search,
    () => {
      pendingSearch = null;
    }
  );
  return {
    read: (key) => new URLSearchParams(address.search).get(key) ?? undefined,
    write: (key, value) => {
      const current =
        pendingSearch ?? untrack(() => address.search).replace(/^\?/, '');
      const query = new URLSearchParams(current);
      if (value === undefined) query.delete(key);
      else query.set(key, value);
      const search = query.toString();
      if (search === current) return;
      pendingSearch = search;
      const to = untrack(
        () =>
          `${address.pathname}${search === '' ? '' : `?${search}`}${address.hash}`
      );
      scrollMemory.forget(screenKeyOf(to));
      go(to, { replace: true, scroll: false });
    },
  };
}

export type AppRouterProviderProps = {
  readonly documentHistory?: boolean | undefined;
  readonly children: JSX.Element;
};

type DeviceBackRegister = (handler: () => void, fallback: string) => () => void;

type GoOptions = { replace: boolean; scroll?: boolean };

type Go = (to: string | number, options?: GoOptions) => void;
type ScheduleNavigation = (to: string | number, options?: GoOptions) => boolean;

function screenPath(to: string): string {
  const path = to.split(/[?#]/, 1)[0] ?? to;
  return normalizePath(path);
}

function changesScreen(to: string | number, pathname: string): boolean {
  return typeof to === 'number' || screenPath(to) !== normalizePath(pathname);
}

function createPaintedGo(
  frame: FramePort | undefined,
  timers: Timers | undefined,
  commit: Go
): ScheduleNavigation {
  const pending: { to: string | number; options?: GoOptions }[] = [];
  let stop = (): void => undefined;
  let scheduled = false;
  onCleanup(() => stop());
  const flush = (): void => {
    stop = (): void => undefined;
    scheduled = false;
    // Commit one navigation per post-paint turn: each commit
    // re-renders the matched screen, so committing every queued
    // navigation in one timer task stacks full renders on a
    // single frame. Remaining navigations get their own paint.
    const next = pending.shift();
    if (next !== undefined) commit(next.to, next.options);
    if (pending.length > 0 && frame !== undefined && timers !== undefined) {
      scheduled = true;
      stop = afterPaint(frame, timers, flush);
    }
  };
  return (to, options) => {
    if (
      !frame?.synchronizedWithPaint ||
      timers === undefined ||
      isInPostPaintTurn(frame, timers)
    ) {
      commit(to, options);
      return true;
    }
    if (
      typeof to === 'string' &&
      !options?.replace &&
      pending.at(-1)?.to === to
    )
      return false;
    pending.push(options === undefined ? { to } : { to, options });
    if (!scheduled) {
      scheduled = true;
      stop = afterPaint(frame, timers, flush);
    }
    return true;
  };
}

type HistoryCursor = {
  confirmed: boolean;
  poppingFromApp: boolean;
  deviceBack: (() => void) | undefined;
  depth: number;
  buffered: number;
  moveDepth: (delta: number) => void;
};

function followBrowserMove(
  event: BeforeLeaveEventArgs,
  cursor: HistoryCursor
): void {
  if (typeof event.to !== 'number') return;
  const leavesBuffer =
    event.to === -1 && cursor.depth > 0 && cursor.buffered === cursor.depth;
  cursor.moveDepth(event.to);
  if (leavesBuffer) window.history.go(-1);
}

function leaveGuard(
  event: BeforeLeaveEventArgs,
  cursor: HistoryCursor,
  navigation: ReturnType<typeof usePendingNavigation>
): void {
  if (typeof event.to === 'number' && event.to < 0) {
    if (cursor.poppingFromApp) {
      cursor.poppingFromApp = false;
      return;
    }
    if (cursor.deviceBack && !event.defaultPrevented) {
      event.preventDefault();
      cursor.deviceBack();
      return;
    }
  }
  if (cursor.confirmed || event.defaultPrevented || !navigation?.blocked()) {
    followBrowserMove(event, cursor);
    return;
  }
  event.preventDefault();
  navigation.request(() => {
    cursor.confirmed = true;
    try {
      event.retry();
    } finally {
      cursor.confirmed = false;
    }
  });
}

type AppRouterParts = {
  readonly location: ReturnType<typeof useLocation>;
  readonly go: ScheduleNavigation;
  readonly confirmNavigation: ReturnType<typeof useConfirmNavigation>;
  readonly cursor: HistoryCursor;
  readonly moveDepth: (delta: number) => void;
  readonly canGoBack: Accessor<boolean>;
  readonly scrollMemory: ScrollMemory;
  readonly transition: NavigationTransitionRuntime;
};

function createAppRouter(parts: AppRouterParts): AppRouter {
  const { location, go, confirmNavigation, cursor, scrollMemory, transition } =
    parts;
  const currentHref = () =>
    `${normalizePath(location.pathname)}${location.search}${location.hash}`;
  return {
    push(href) {
      const path = normalizePath(hrefToPath(href));
      if (path === untrack(currentHref)) return;
      confirmNavigation(() => {
        scrollMemory.forget(screenKeyOf(path));
        const fromPath = untrack(() => location.pathname);
        transition.recordPush(fromPath, screenPath(path));
        if (go(path)) {
          parts.moveDepth(1);
        }
      });
    },
    replace(href) {
      const path = normalizePath(hrefToPath(href));
      confirmNavigation(() => {
        scrollMemory.forget(screenKeyOf(path));
        const fromPath = untrack(() => location.pathname);
        transition.recordReplace(fromPath, screenPath(path));
        go(path, { replace: true });
      });
    },
    back() {
      if (cursor.depth === 0) return;
      const steps = cursor.buffered === cursor.depth ? 2 : 1;
      confirmNavigation(() => {
        const fromPath = untrack(() => location.pathname);
        transition.recordPop(fromPath, 1);
        parts.moveDepth(-steps);
        cursor.poppingFromApp = true;
        go(-steps);
      });
    },
    canGoBack: parts.canGoBack,
    currentHref,
  };
}

function registerDeviceBack(
  cursor: HistoryCursor,
  moveDepth: (delta: number) => void,
  options: { readonly documentHistory?: boolean | undefined }
): DeviceBackRegister {
  return (handler, fallback) => {
    if (options.documentHistory) {
      if (cursor.depth === 0) {
        prepareDeviceBack(fallback);
        moveDepth(1);
      }
      if (cursor.buffered !== cursor.depth) {
        armDeviceBackBuffer();
        moveDepth(1);
        cursor.buffered = cursor.depth;
      }
    }
    cursor.deviceBack = handler;
    return () => {
      if (cursor.deviceBack === handler) cursor.deviceBack = undefined;
    };
  };
}

function createScreenGo(
  navigate: Go,
  cursor: HistoryCursor,
  location: { readonly pathname: string }
): ScheduleNavigation {
  const commit = (to: string | number, options?: GoOptions): void => {
    cursor.confirmed = true;
    try {
      navigate(to, options);
    } finally {
      cursor.confirmed = false;
    }
  };
  const frame = useOptionalFramePort();
  const timers = useOptionalTimers();
  const paintScreen = createPaintedGo(frame, timers, commit);
  return (to, options) => {
    const pathname = untrack(() => location.pathname);
    if (changesScreen(to, pathname)) return paintScreen(to, options);
    commit(to, options);
    return true;
  };
}

function createHistoryCursor() {
  const [canGoBack, setCanGoBack] = createSignal(false);
  const cursor: HistoryCursor = {
    confirmed: false,
    poppingFromApp: false,
    deviceBack: undefined,
    depth: 0,
    buffered: 0,
    moveDepth: () => undefined,
  };
  const moveDepth = (delta: number): void => {
    cursor.depth = Math.max(0, cursor.depth + delta);
    if (cursor.depth < cursor.buffered) cursor.buffered = 0;
    setCanGoBack(cursor.depth > 0);
  };
  cursor.moveDepth = moveDepth;
  return { cursor, canGoBack, moveDepth };
}

function createRouterRuntime(props: AppRouterProviderProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const navigation = usePendingNavigation();
  const confirmNavigation = useConfirmNavigation();
  const { cursor, canGoBack, moveDepth } = createHistoryCursor();
  const transition = createNavigationTransitionRuntime(
    untrack(() => location.pathname)
  );
  const go = createScreenGo(navigate, cursor, location);
  createSteadyEffect(
    () => location.pathname,
    (pathname) => {
      cursor.poppingFromApp = false;
      transition.syncPathname(pathname);
    }
  );
  useBeforeLeave((event) => {
    leaveGuard(event, cursor, navigation);
    if (!event.defaultPrevented) {
      transition.prepareLeave(
        untrack(() => location.pathname),
        event.to
      );
    }
  });
  const scrollMemory = createScrollMemory(REMEMBERED_SCREEN_SCROLLS);
  const router = createAppRouter({
    location,
    go,
    confirmNavigation,
    cursor,
    moveDepth,
    canGoBack,
    scrollMemory,
    transition,
  });
  return {
    router,
    navigationState: createAddressNavigationState(location, go, scrollMemory),
    register: registerDeviceBack(cursor, moveDepth, props),
    scrollMemory,
    location,
    transition: transition.controller,
  };
}

function RoutedAppRouter(props: AppRouterProviderProps): JSX.Element {
  const {
    router,
    navigationState,
    register,
    scrollMemory,
    location,
    transition,
  } = createRouterRuntime(props);
  return (
    <DeviceBackContext value={register}>
      <NavigationTransitionProvider value={transition}>
        <AppRouterContext value={router}>
          <ScrollMemoryContext value={scrollMemory}>
            <ScreenKeyContext value={() => screenKeyAt(location)}>
              <NavigationStateContext value={navigationState}>
                {props.children}
              </NavigationStateContext>
            </ScreenKeyContext>
          </ScrollMemoryContext>
        </AppRouterContext>
      </NavigationTransitionProvider>
    </DeviceBackContext>
  );
}

/**
 * Routing seam for the design system and sub libs: a small `AppRouter`
 * facade over `@solidjs/router` so screens never import the router directly.
 *
 * `canGoBack` is tracked by this facade (SPA history depth since the app
 * mounted) so "back" only pops entries this app pushed; otherwise callers
 * `replace` to a fallback (see `useBreadcrumbNav`).
 */
export function AppRouterProvider(props: AppRouterProviderProps): JSX.Element {
  return (
    <PendingNavigationProvider>
      <RoutedAppRouter documentHistory={props.documentHistory}>
        {props.children}
      </RoutedAppRouter>
    </PendingNavigationProvider>
  );
}

type StaticRouterProps = {
  readonly router: AppRouter;
  readonly children: JSX.Element;
};

function StaticRouterContext(props: StaticRouterProps): JSX.Element {
  const router = untrack(() => props.router);
  const confirmNavigation = useConfirmNavigation();
  const guarded: AppRouter = {
    push: (href) => confirmNavigation(() => router.push(href)),
    replace: (href) => confirmNavigation(() => router.replace(href)),
    back: () => confirmNavigation(router.back),
    canGoBack: router.canGoBack,
    ...(router.currentHref === undefined
      ? {}
      : { currentHref: router.currentHref }),
  };
  return <AppRouterContext value={guarded}>{props.children}</AppRouterContext>;
}

export function StaticAppRouterProvider(props: StaticRouterProps): JSX.Element {
  return (
    <PendingNavigationProvider>
      <StaticRouterContext router={props.router}>
        {props.children}
      </StaticRouterContext>
    </PendingNavigationProvider>
  );
}

export function useOptionalRouter(): AppRouter | undefined {
  return useContext(AppRouterContext) ?? undefined;
}

export function useRouter(): AppRouter {
  const router = useOptionalRouter();
  if (router === undefined) {
    throw new Error('useRouter: AppRouterProvider missing');
  }
  return router;
}

export function usePathname(): Accessor<string> {
  const location = useLocation();
  const matches = useRouteMatches();
  return createMemo(() => {
    const address = normalizePath(location.pathname);
    const route = normalizePath(matches().at(-1)?.path ?? address);
    return route.toLowerCase() === address.toLowerCase() ? route : address;
  });
}

export function useLocalSearchParams<
  T extends Record<string, string | undefined> = Record<
    string,
    string | undefined
  >,
>(): Accessor<T> {
  const params = useParams<T>();
  const [search] = useSearchParams();
  return () => {
    const firstValues: Record<string, string | undefined> = Object.fromEntries(
      Object.entries(search).map(
        ([key, value]): [string, string | undefined] => [
          key,
          Array.isArray(value) ? value[0] : value,
        ]
      )
    );
    return { ...firstValues, ...params };
  };
}
