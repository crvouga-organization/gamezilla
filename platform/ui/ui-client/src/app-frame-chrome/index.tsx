import { createSteadyEffect } from '@platform/clock-client/steady';
import {
  type ComponentDataSet,
  dataAttrs,
} from '@platform/ui-shared/component-id';
import { dynamic, type JSX } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  createMemo,
  createSignal,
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

export function useSetAppFrameHeader(
  node: AppFrameHeaderOverride,
  active: Accessor<boolean> = () => true
): void {
  const ctx = useContext(AppFrameChromeContext);
  if (ctx === null) return;
  createSteadyEffect(active, (isActive) =>
    isActive ? ctx.overrideHeader(node) : undefined
  );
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
  createSteadyEffect(active, (isActive) => {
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

export function scrollActiveTabPaneToTop(
  target: HTMLElement,
  behavior: ScrollBehavior
): void {
  const frame =
    target.closest('[data-component="AppFrame"]') ?? target.ownerDocument;
  const scrollers = frame.querySelectorAll<HTMLElement>(
    '[data-tab-active="true"]:not([data-tab-pane="__tabs__"]) :is(.scroll, [data-component="VirtualList"])'
  );
  for (const scroller of scrollers) {
    if (
      scroller.scrollTop <= 0 ||
      scroller.closest('[hidden], [inert], [data-tab-active="false"]')
    )
      continue;
    if (typeof scroller.scrollTo === 'function')
      scroller.scrollTo({ top: 0, behavior });
    else scroller.scrollTop = 0;
  }
}

type BottomChromeKind = 'bar' | 'commands' | 'commands-tools' | undefined;

type BottomChromeState = {
  readonly chrome: BottomChromeKind;
  readonly bottomActions: boolean;
  readonly formActions: HTMLElement | undefined;
};

const EMPTY_BOTTOM_CHROME: BottomChromeState = {
  chrome: undefined,
  bottomActions: false,
  formActions: undefined,
};

function sameBottomChrome(a: BottomChromeState, b: BottomChromeState): boolean {
  return (
    a.chrome === b.chrome &&
    a.bottomActions === b.bottomActions &&
    a.formActions === b.formActions
  );
}

const MAX_VISIBILITY_DEPTH = 64;

function isElementVisible(el: HTMLElement): boolean {
  if (el.closest('[hidden]') !== null) return false;
  const view = el.ownerDocument.defaultView;
  if (view === null || typeof view.getComputedStyle !== 'function') return true;
  let node: HTMLElement | null = el;
  for (let depth = 0; depth < MAX_VISIBILITY_DEPTH; depth += 1) {
    if (node === null) return true;
    const style = view.getComputedStyle(node);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    node = node.parentElement;
  }
  return true;
}

function visibleElement(
  root: ParentNode,
  selector: string
): HTMLElement | undefined {
  for (const el of root.querySelectorAll<HTMLElement>(selector)) {
    if (isElementVisible(el)) return el;
  }
  return undefined;
}

function hasVisibleMatch(root: ParentNode, selector: string): boolean {
  return visibleElement(root, selector) !== undefined;
}

function bottomChromeKind(root: ParentNode): BottomChromeKind {
  if (
    hasVisibleMatch(
      root,
      '[data-component="BottomTabBar"], [data-component="AppTabBar"], [data-component="ScreenFooter"]'
    )
  )
    return 'bar';
  if (
    hasVisibleMatch(
      root,
      '[data-game-slot="controls"] [data-component="GameCommandBar"], [data-view-actions] [data-component="GameCommandBar"]'
    )
  )
    return hasVisibleMatch(root, '[data-game-tools]')
      ? 'commands-tools'
      : 'commands';
  return undefined;
}

function detectBottomChrome(root: ParentNode): BottomChromeState {
  return {
    chrome: bottomChromeKind(root),
    formActions: visibleElement(
      root,
      '[data-component="ScreenFooter"] [data-component="FormActionsFooter"]'
    ),
    bottomActions: hasVisibleMatch(
      root,
      '[data-bottom-actions], [data-view-actions]'
    ),
  };
}

const BOTTOM_CHROME_SELECTOR =
  '[data-component="BottomTabBar"], [data-component="AppTabBar"], [data-component="ScreenFooter"], [data-component="FormActionsFooter"], [data-component="GameCommandBar"], [data-game-tools], [data-bottom-actions], [data-view-actions], [data-component="LiveSpacePill"][data-placement="dock"]';

function nodeTouchesBottomChrome(node: Node): boolean {
  return (
    node instanceof Element &&
    (node.matches(BOTTOM_CHROME_SELECTOR) ||
      node.querySelector(BOTTOM_CHROME_SELECTOR) !== null)
  );
}

function affectsBottomChrome(records: readonly MutationRecord[]): boolean {
  return records.some((record) => {
    if (
      record.target instanceof Element &&
      record.target.closest('[data-toast-host], [data-game-board]') !== null
    )
      return false;
    if (record.type === 'attributes')
      return (
        record.attributeName === 'data-bottom-actions' ||
        nodeTouchesBottomChrome(record.target)
      );
    return (
      Array.from(record.addedNodes).some(nodeTouchesBottomChrome) ||
      Array.from(record.removedNodes).some(nodeTouchesBottomChrome)
    );
  });
}

function observeFormClearance(
  stack: HTMLElement | undefined,
  actions: HTMLElement | undefined
): (() => void) | undefined {
  const host = stack?.parentElement;
  const view = actions?.ownerDocument.defaultView;
  if (!stack || !actions || !host || !view) return undefined;
  const measure = (): void => {
    const buttons = actions.getBoundingClientRect();
    const alerts = host.getBoundingClientRect();
    const beside = alerts.right <= buttons.left || alerts.left >= buttons.right;
    if (beside || alerts.top >= buttons.bottom || buttons.top < alerts.height) {
      stack.style.removeProperty('--toast-form-clearance');
      return;
    }
    stack.style.setProperty(
      '--toast-form-clearance',
      String(buttons.top - alerts.bottom) + 'px'
    );
  };
  measure();
  const observer =
    typeof ResizeObserver === 'undefined'
      ? undefined
      : new ResizeObserver(measure);
  observer?.observe(host);
  observer?.observe(actions);
  if (actions.parentElement) observer?.observe(actions.parentElement);
  view.addEventListener('resize', measure);
  view.addEventListener('scroll', measure, true);
  return () => {
    observer?.disconnect();
    view.removeEventListener('resize', measure);
    view.removeEventListener('scroll', measure, true);
    stack.style.removeProperty('--toast-form-clearance');
  };
}

export function useBottomChrome(
  anchor: Accessor<'top' | 'dialog' | 'bottom'>,
  containedPortalHost: Accessor<HTMLElement | undefined>,
  stack: Accessor<HTMLElement | undefined>
) {
  const dockedPill = useAppFrameDockedPill();
  const scope = (): ParentNode =>
    containedPortalHost()?.parentElement ?? document;
  const [revision, setRevision] = createSignal(0);
  const bump = (): void => {
    setRevision((n) => n + 1);
  };
  createSteadyEffect(
    () => (anchor() === 'bottom' ? scope() : undefined),
    (target) => {
      if (target === undefined) return undefined;
      bump();
      if (typeof MutationObserver === 'undefined') return undefined;
      const observed: Node = target instanceof Document ? target.body : target;
      const observer = new MutationObserver((records) => {
        if (affectsBottomChrome(records)) bump();
      });
      observer.observe(observed, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['hidden', 'style', 'class', 'data-bottom-actions'],
      });
      return () => observer.disconnect();
    }
  );
  const chrome = createMemo(
    () => {
      revision();
      return anchor() === 'bottom'
        ? detectBottomChrome(scope())
        : EMPTY_BOTTOM_CHROME;
    },
    { equals: sameBottomChrome }
  );
  createSteadyEffect(
    () => ({ stack: stack(), actions: chrome().formActions }),
    (current) => observeFormClearance(current.stack, current.actions)
  );
  const hasDockedPill = (): boolean => {
    if (dockedPill()) return true;
    if (anchor() !== 'bottom') return false;
    revision();
    return hasVisibleMatch(
      scope(),
      '[data-component="LiveSpacePill"][data-placement="dock"]'
    );
  };
  return { chrome, hasDockedPill };
}
