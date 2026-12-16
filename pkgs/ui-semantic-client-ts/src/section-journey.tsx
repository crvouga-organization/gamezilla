import { useTimers } from '@pkgs/clock-client-ts/solid';
import { usePathname } from '@pkgs/ui-root-client-ts/app-router';
import { KeepAlivePane } from '@pkgs/ui-root-client-ts/screen-focus';
import { normalizePath } from '@pkgs/ui-root-shared-ts/href';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  type Component,
  createContext,
  createEffect,
  createMemo,
  createSignal,
  For,
  Show,
  useContext,
} from 'solid-js';
import { Section } from './section-layout';

const PREWARM_INITIAL_DELAY_MS = 120;
const PREWARM_STEP_DELAY_MS = 60;

type Destination = {
  readonly path: string;
  readonly component?: Component & {
    readonly preload?: () => Promise<unknown>;
  };
};

function useIdleTabPrewarm<T extends Destination>(args: {
  readonly ready: Accessor<boolean>;
  readonly tabRoutes: readonly T[];
  readonly mountedTabs: Accessor<readonly T[]>;
  readonly onPrewarm: (route: T) => void;
}): void {
  const timers = useTimers();
  createEffect(
    () => ({ ready: args.ready(), mounted: args.mountedTabs() }),
    ({ ready, mounted }) => {
      if (!ready) return undefined;
      const next = args.tabRoutes.find((route) => !mounted.includes(route));
      if (next === undefined) return undefined;
      const delay =
        mounted.length <= 1 ? PREWARM_INITIAL_DELAY_MS : PREWARM_STEP_DELAY_MS;
      let cancelled = false;
      const mount = () => {
        if (!cancelled) args.onPrewarm(next);
      };
      const handle = timers.setTimeout(() => {
        const loading = next.component?.preload?.();
        if (loading === undefined) mount();
        else void loading.then(mount, () => undefined);
      }, delay);
      return () => {
        cancelled = true;
        timers.clearTimeout(handle);
      };
    }
  );
}

function useMountedTabs<T extends Destination>(args: {
  readonly tabRoutes: readonly T[];
  readonly activeTab: Accessor<T | undefined>;
  readonly prewarmReady: Accessor<boolean>;
}): Accessor<readonly T[]> {
  const [prewarmed, setPrewarmed] = createSignal<readonly T[]>([]);
  const mountedTabs = createMemo<readonly T[]>((prev = []) => {
    let next = prev;
    const current = args.activeTab();
    if (current !== undefined && !next.includes(current)) {
      next = [...next, current];
    }
    for (const route of prewarmed()) {
      if (!next.includes(route)) next = [...next, route];
    }
    return next;
  });
  useIdleTabPrewarm({
    ready: args.prewarmReady,
    tabRoutes: args.tabRoutes,
    mountedTabs,
    onPrewarm: (route) =>
      setPrewarmed((prev) => (prev.includes(route) ? prev : [...prev, route])),
  });
  return mountedTabs;
}

type Journey<T extends Destination> = {
  mounted: Accessor<readonly T[]>;
  active: Accessor<T | undefined>;
};

export function useDestinations<T extends Destination>(
  routes: readonly T[],
  ready: Accessor<boolean>
): Journey<T> {
  const path = usePathname();
  const active = createMemo(() => {
    const location = path();
    return routes.find((route) => normalizePath(route.path) === location);
  });
  const mounted = useMountedTabs({
    tabRoutes: routes,
    activeTab: active,
    prewarmReady: () => active() !== undefined && ready(),
  });
  return { mounted, active };
}

export function Destinations<T extends Destination>(props: {
  routes: Journey<T>;
  open: (entry: T) => JSX.Element;
  fallback?: JSX.Element;
  navigation: JSX.Element;
}): JSX.Element {
  return (
    <Section purpose="workspace">
      <Section purpose="tabViewport">
        <For each={props.routes.mounted()}>
          {(route) => (
            <KeepAlivePane
              paneId={route.path}
              active={() => props.routes.active() === route}
            >
              {props.open(route)}
            </KeepAlivePane>
          )}
        </For>
        <Show when={props.routes.active() === undefined}>{props.fallback}</Show>
      </Section>
      {props.navigation}
    </Section>
  );
}

const EMPTY_RETAINED: Accessor<ReadonlySet<string>> = () => new Set();
const RetainedRoutesContext = /* @__PURE__ */ createContext<
  Accessor<ReadonlySet<string>>
>(EMPTY_RETAINED);

type PrimaryJourneyProps =
  | {
      readonly destinations: readonly Destination[];
      readonly retained?: readonly string[] | undefined;
      readonly primary: JSX.Element;
      readonly children: JSX.Element;
    }
  | {
      readonly purpose: 'retained-pane';
      readonly paneId: string;
      readonly active: Accessor<boolean>;
      readonly children: JSX.Element;
    }
  | {
      readonly purpose: 'retained-fallback';
      readonly path: string;
      readonly children: JSX.Element;
    };

export function PrimaryJourney(props: PrimaryJourneyProps): JSX.Element {
  if ('purpose' in props) {
    if (props.purpose === 'retained-pane') {
      return (
        <KeepAlivePane paneId={props.paneId} active={props.active}>
          <RetainedRoutesContext value={EMPTY_RETAINED}>
            {props.children}
          </RetainedRoutesContext>
        </KeepAlivePane>
      );
    }
    const retained = useContext(RetainedRoutesContext);
    return (
      <Show when={!retained().has(normalizePath(props.path))}>
        {props.children}
      </Show>
    );
  }
  const path = usePathname();
  const paths = createMemo(
    () => new Set(props.destinations.map((route) => normalizePath(route.path)))
  );
  const retained = createMemo(
    () => new Set((props.retained ?? []).map((entry) => normalizePath(entry)))
  );
  return (
    <RetainedRoutesContext value={retained}>
      <KeepAlivePane paneId="__tabs__" active={() => paths().has(path())}>
        {props.primary}
      </KeepAlivePane>
      {props.children}
    </RetainedRoutesContext>
  );
}
