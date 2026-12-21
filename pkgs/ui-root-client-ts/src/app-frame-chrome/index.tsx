import {
  type ComponentDataSet,
  dataAttrs,
} from '@pkgs/ui-root-shared-ts/component-id';
import { dynamic, type JSX } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  onSettled,
  Show,
  useContext,
} from 'solid-js';
import barStyles from '../app-bar/bar-surface.module.css';
import { activityLocation } from '../layout-props';
import type { ScreenBaseBreadcrumb } from '../screen-base-types';
import { useScreenActive } from '../screen-focus/index';
import { useLayoutMode } from '../use-layout-mode';

export const ApplicationNavigation = /* @__PURE__ */ createContext<
  'workspace' | 'application'
>('workspace');

export function useActivityLocation() {
  const host = useContext(ApplicationNavigation);
  const mode = useLayoutMode();
  return () => activityLocation(host, mode());
}

export type BarProps = {
  /** The landmark the bar is. */
  as?: 'header' | 'nav' | 'div' | undefined;
  /** Names a `nav` landmark. */
  label?: string | undefined;
  /**
   * Shared top-bar shell frame:
   * - `'wide'`: wide floating bar surface (`AppBar`, `OpeningDirectory`).
   * - `'responsive'`: wide floating bar surface on wide layouts and full-bleed
   *   surface strip with bottom hairline on compact layouts (`SpaceBar`).
   * Omit for an unframed flat bar row (`BottomTabBar`).
   */
  frame?: 'wide' | 'responsive' | undefined;
  /** Optional class added to the outer frame element (e.g. for container queries). */
  frameClass?: string | undefined;
  children: JSX.Element;
  /** DOM `data-*` identifiers (`data-component`, `data-src`, …). */
  dataSet?: ComponentDataSet | undefined;
};

function BarRow(props: { bar: BarProps }): JSX.Element {
  const Host = dynamic(() => props.bar.as ?? 'div');
  return (
    <Host
      class={barStyles['bar']}
      data-bar=""
      aria-label={props.bar.label}
      {...dataAttrs({ component: 'Bar', ...props.bar.dataSet })}
    >
      {props.bar.children}
    </Host>
  );
}

/**
 * `Bar` -- one row across the top or the bottom of the app, at the bar
 * height. When `frame` is set, wraps the row in the single shared top-bar
 * frame so `AppBar`, `SpaceBar`, and `OpeningDirectory` share one surface,
 * geometry, and width constraint without competing chrome implementations.
 *
 * @example
 * ```tsx
 * <Bar as="header" frame="wide">…</Bar>
 * ```
 */
export function Bar(props: BarProps): JSX.Element {
  return (
    <Show when={props.frame} fallback={<BarRow bar={props} />}>
      {(frame) => {
        const mode = useLayoutMode();
        return (
          <div
            class={[barStyles['barFrame'], props.frameClass]}
            data-bar-frame=""
            data-layout={frame() === 'wide' ? 'wide' : mode()}
          >
            <BarRow bar={props} />
          </div>
        );
      }}
    </Show>
  );
}

type ScreenNavigation = {
  readonly titleId: Accessor<string | undefined>;
  readonly breadcrumbs: Accessor<readonly ScreenBaseBreadcrumb[]>;
  readonly actions: Accessor<JSX.Element | null>;
};

export type AppFrameHeaderOverride = JSX.Element | false | null;

type Entry<T> = { readonly node: T };

type AppFrameChromeContextValue = {
  readonly headerOverride: Accessor<AppFrameHeaderOverride>;
  readonly overrideHeader: (node: AppFrameHeaderOverride) => () => void;
  readonly liveSpace: Accessor<JSX.Element | null>;
  readonly publishLiveSpace: (node: JSX.Element) => () => void;
  readonly dockedPillCount: Accessor<number>;
  readonly publishDockedPill: () => () => void;
  readonly screenNavigation: () => boolean;
  readonly screen: Accessor<ScreenNavigation | null>;
  readonly publishScreen: (screen: ScreenNavigation) => () => void;
  readonly globalTrailing: Accessor<JSX.Element | null>;
  readonly globalStatus: Accessor<JSX.Element | null>;
  readonly notifications: Accessor<JSX.Element | null>;
};

const AppFrameChromeContext = createContext<AppFrameChromeContextValue | null>(
  null
);

export type AppFrameChromeProviderProps = {
  /**
   * Wide screens publish their breadcrumbs to the `AppBar`: on a subscreen
   * the bar shows them, the page heading included, in place of the app's
   * destinations. Only where an `AppBar` is mounted.
   */
  readonly screenNavigation?: boolean | undefined;
  /** Always-visible trailing chrome (e.g. avatar global menu). */
  readonly globalTrailing?: JSX.Element | undefined;
  /**
   * The status part of the trailing chrome alone (working offline, the
   * connection missing), for a bar that leaves the account menu out.
   */
  readonly globalStatus?: JSX.Element | undefined;
  /**
   * The notifications bell with its unread badge, for a bar that replaces
   * the app bar (a space's), so an invitation is never invisible mid-game.
   */
  readonly notifications?: JSX.Element | undefined;
  readonly children: JSX.Element;
};

function useRegistration<T>(): [Accessor<T | null>, (node: T) => () => void] {
  const [entry, setEntry] = createSignal<Entry<T> | null>(null, {
    ownedWrite: true,
  });
  const node = createMemo(() => entry()?.node ?? null);
  const register = (next: T) => {
    const mine = { node: next };
    setEntry(() => mine);
    return () => {
      setEntry((current) => (current === mine ? null : current));
    };
  };
  return [node, register];
}

/**
 * App-frame chrome registry: screens can override (or hide) the app bar for
 * their lifetime, publish their breadcrumbs into it, and a minimized space
 * publishes its pill into it.
 */
export function AppFrameChromeProvider(
  props: AppFrameChromeProviderProps
): JSX.Element {
  const [headerOverride, overrideHeader] =
    useRegistration<AppFrameHeaderOverride>();
  const [liveSpace, publishLiveSpace] = useRegistration<JSX.Element>();
  const [screen, publishScreen] = useRegistration<ScreenNavigation>();
  const [dockedPillCount, setDockedPillCount] = createSignal(0);
  const publishDockedPill = (): (() => void) => {
    setDockedPillCount((count) => count + 1);
    return () => setDockedPillCount((count) => count - 1);
  };
  const value: AppFrameChromeContextValue = {
    headerOverride: () => headerOverride() ?? null,
    overrideHeader,
    liveSpace,
    publishLiveSpace,
    dockedPillCount,
    publishDockedPill,
    screenNavigation: () => props.screenNavigation === true,
    screen,
    publishScreen,
    globalTrailing: () => props.globalTrailing ?? null,
    globalStatus: () => props.globalStatus ?? null,
    notifications: () => props.notifications ?? null,
  };
  return (
    <AppFrameChromeContext value={value}>
      {props.children}
    </AppFrameChromeContext>
  );
}

export function useSetAppFrameHeader(node: AppFrameHeaderOverride): void {
  const ctx = useContext(AppFrameChromeContext);
  if (ctx === null) return;
  onCleanup(ctx.overrideHeader(node));
}

export function usePublishLiveSpace(node: JSX.Element): void {
  const ctx = useContext(AppFrameChromeContext);
  if (ctx === null) return;
  onSettled(() => ctx.publishLiveSpace(node));
}

export function usePublishDockedPill(): void {
  const ctx = useContext(AppFrameChromeContext);
  if (ctx === null) return;
  onSettled(() => ctx.publishDockedPill());
}

export function useAppFrameDockedPill(): Accessor<boolean> {
  const ctx = useContext(AppFrameChromeContext);
  return () => (ctx?.dockedPillCount() ?? 0) > 0;
}

export function usePublishScreenNavigation(
  breadcrumbs: Accessor<readonly ScreenBaseBreadcrumb[]>,
  titleId: Accessor<string | undefined>,
  actions: Accessor<JSX.Element | null> = () => null
): Accessor<boolean> {
  const ctx = useContext(AppFrameChromeContext);
  if (ctx === null) return () => false;
  const active = useScreenActive();
  createEffect(active, (isActive) => {
    if (!isActive) return undefined;
    return ctx.publishScreen({ breadcrumbs, titleId, actions });
  });
  return () => ctx.screenNavigation() && ctx.headerOverride() === null;
}

export function useAppFrameBreadcrumbs(): Accessor<
  readonly ScreenBaseBreadcrumb[]
> {
  const ctx = useContext(AppFrameChromeContext);
  return () =>
    ctx?.screenNavigation() === true ? (ctx.screen()?.breadcrumbs() ?? []) : [];
}

export function useAppFrameScreenActions(): Accessor<JSX.Element | null> {
  const ctx = useContext(AppFrameChromeContext);
  return () =>
    ctx?.screenNavigation() === true ? (ctx.screen()?.actions() ?? null) : null;
}

export function useAppFrameScreenTitleId(): Accessor<string | undefined> {
  const ctx = useContext(AppFrameChromeContext);
  return () => ctx?.screen()?.titleId();
}

export function useAppFrameLiveSpace(): Accessor<JSX.Element | null> {
  const ctx = useContext(AppFrameChromeContext);
  return () => ctx?.liveSpace() ?? null;
}

export function useAppFrameGlobalTrailing(): Accessor<JSX.Element | null> {
  const ctx = useContext(AppFrameChromeContext);
  return () => ctx?.globalTrailing() ?? null;
}

export function useAppFrameGlobalStatus(): Accessor<JSX.Element | null> {
  const ctx = useContext(AppFrameChromeContext);
  return () => ctx?.globalStatus() ?? null;
}

export function useAppFrameNotifications(): Accessor<JSX.Element | null> {
  const ctx = useContext(AppFrameChromeContext);
  return () => ctx?.notifications() ?? null;
}

export function useAppFrameHeader(
  defaultHeader: () => JSX.Element
): Accessor<JSX.Element> {
  const ctx = useContext(AppFrameChromeContext);
  return () => {
    const override = ctx?.headerOverride() ?? null;
    if (override === false) return null;
    if (override !== null) return override;
    return defaultHeader();
  };
}

export function useAppFrameHeaderOverridden(): Accessor<boolean> {
  const ctx = useContext(AppFrameChromeContext);
  return () => (ctx?.headerOverride() ?? null) !== null;
}
