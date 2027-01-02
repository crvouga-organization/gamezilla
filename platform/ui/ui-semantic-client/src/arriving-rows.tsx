import { whenForegroundIdle } from '@platform/clock-client/display-refresh';
import {
  afterPaint,
  useOptionalFramePort,
  useTimers,
} from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { LoadingShape } from '@platform/ui-client/loading-state';
import { MenuRow } from '@platform/ui-client/menu-row';
import { MenuSection } from '@platform/ui-client/menu-section';
import {
  useOptionalNavigationTransition,
  useRegisterModalPrefixes,
  useRegisterTabPaths,
} from '@platform/ui-client/navigation-transition';
import { StackVertical } from '@platform/ui-client/stack';
import { VisuallyHidden } from '@platform/ui-client/visually-hidden';
import { normalizePath } from '@platform/ui-shared/href';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  type Component,
  createMemo,
  createSignal,
  For,
} from 'solid-js';
import type { Tracking } from './structure-policy';

const ARRIVING_ROWS = [0, 1, 2, 3] as const;

/** A list still on its way, in the shape of its rows. */
export function ArrivingRows(props: {
  caption: JSX.Element | undefined;
  dataSet: Tracking | undefined;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <StackVertical
      role="status"
      aria-busy
      dataSet={{ component: 'LoadingState', ...props.dataSet }}
    >
      <VisuallyHidden>{props.caption ?? t`Loading…`}</VisuallyHidden>
      <LoadingShape>
        <StackVertical aria-hidden>
          <MenuSection title={<span data-placeholder="short" />}>
            <For each={ARRIVING_ROWS}>
              {() => (
                <MenuRow
                  title={<span data-placeholder="long" />}
                  caption={<span data-placeholder="medium" />}
                />
              )}
            </For>
          </MenuSection>
        </StackVertical>
      </LoadingShape>
    </StackVertical>
  );
}

const PREWARM_INITIAL_DELAY_MS = 120;
const PREWARM_STEP_DELAY_MS = 60;

export type Destination = {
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
  const frame = useOptionalFramePort();
  createSteadyEffect(
    () => ({ ready: args.ready(), mounted: args.mountedTabs() }),
    ({ ready, mounted }) => {
      if (!ready) return undefined;
      const next = args.tabRoutes.find((route) => !mounted.includes(route));
      if (next === undefined) return undefined;
      const delay =
        mounted.length <= 1 ? PREWARM_INITIAL_DELAY_MS : PREWARM_STEP_DELAY_MS;
      let cancelled = false;
      let stopPaint = (): void => undefined;
      let stopIdle = (): void => undefined;
      const mount = () => {
        if (!cancelled)
          stopIdle = whenForegroundIdle(() => args.onPrewarm(next));
      };
      const mountAfterPaint = () => {
        if (!cancelled) stopPaint = afterPaint(frame, timers, mount);
      };
      const load = () => {
        const loading = next.component?.preload?.();
        if (loading === undefined) mountAfterPaint();
        else void loading.then(mountAfterPaint, () => undefined);
      };
      const handle = timers.setTimeout(() => {
        stopIdle = whenForegroundIdle(load);
      }, delay);
      return () => {
        cancelled = true;
        stopIdle();
        timers.clearTimeout(handle);
        stopPaint();
      };
    }
  );
}

export function useMountedTabs<T extends Destination>(args: {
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

export function useRetainedPaneUnderlay(
  paneId: () => string,
  active: Accessor<boolean>
): Accessor<boolean> {
  const nav = useOptionalNavigationTransition();
  return () => !active() && nav?.previousPath() === normalizePath(paneId());
}

function modalRoutePrefix(routePath: string): string {
  const staticPart = routePath.split('/:', 1)[0] ?? routePath;
  return normalizePath(staticPart);
}

export function usePrimaryTabUnderlay(
  destinations: () => readonly { readonly path: string }[],
  path: Accessor<string>,
  modals?: () => readonly string[]
): {
  readonly paths: Accessor<ReadonlySet<string>>;
  readonly isUnderlay: Accessor<boolean>;
} {
  const nav = useOptionalNavigationTransition();
  const list = createMemo(() =>
    destinations().map((route) => normalizePath(route.path))
  );
  useRegisterTabPaths(list);
  const modalPrefixes = createMemo(() =>
    (modals?.() ?? []).map(modalRoutePrefix)
  );
  useRegisterModalPrefixes(modalPrefixes);
  const paths = createMemo(() => new Set(list()));
  const isUnderlay = (): boolean => {
    if (paths().has(path())) return false;
    const prev = nav?.previousPath();
    return prev === undefined || paths().has(prev);
  };
  return { paths, isUnderlay };
}
