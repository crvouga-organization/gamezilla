import { t } from '@lingui/core/macro';
import type { ComponentDataSet } from '@pkgs/ui-root-shared-ts/component-id';
import { dataAttrs } from '@pkgs/ui-root-shared-ts/component-id';
import { type JSX, Portal } from '@solidjs/web';
import {
  type Accessor,
  children,
  createContext,
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  Show,
  untrack,
  useContext,
} from 'solid-js';
import { useAppFrameDockedPill } from '../app-frame-chrome/index';
import { CloseIconButton } from '../close-icon-button/index';
import { useContainedPortalHost } from '../overlay-portal/index';
import { createPresence, endingStyleAttr, useSwipeDismiss } from '../presence';
import { useScreenActive } from '../screen-focus/index';
import { useOptionalReducedMotion, useUiCue } from '../theme-context/index';
import styles from './toast-stack.module.css';

type AlertDismissalClaims = {
  readonly claimed: Accessor<boolean>;
  readonly claim: (onDismiss?: () => void) => () => void;
  readonly dismissAll: () => void;
};

const InToastStackContext = createContext(false);

const AlertDismissalContext = createContext<AlertDismissalClaims | null>(null);

export function useInToastStack(): boolean {
  return useContext(InToastStackContext);
}

function createAlertDismissalClaims(): AlertDismissalClaims {
  const [count, setCount] = createSignal(0);
  const handlers = new Set<() => void>();
  return {
    claimed: () => count() > 0,
    claim: (onDismiss) => {
      setCount((current) => current + 1);
      if (onDismiss !== undefined) handlers.add(onDismiss);
      return () => {
        setCount((current) => current - 1);
        if (onDismiss !== undefined) handlers.delete(onDismiss);
      };
    },
    dismissAll: () => {
      for (const handler of [...handlers]) handler();
    },
  };
}

export function useClaimAlertDismissal(
  hasOwnDismissal: Accessor<boolean>,
  onDismiss?: () => void
): void {
  const claims = useContext(AlertDismissalContext);
  createEffect(hasOwnDismissal, (own) =>
    own ? claims?.claim(onDismiss) : undefined
  );
}

export type ToastPlacement =
  | 'dialog'
  | 'top'
  | 'bottom'
  | 'above-commands'
  | 'above-actions';

export type ToastStackProps = {
  /**
   * The alerts showing now (`Notice`s, a compact `ErrorState`): what comes
   * and goes (the connection, the host away, a refused change). Empty
   * draws nothing.
   */
  children?: JSX.Element | undefined;
  /**
   * Where the stack floats on a phone: `bottom` (default), above the
   * screen's own bottom chrome, clear of a page's title and its content's
   * head; `above-commands`, above a game's command bar; `above-actions`,
   * above a tab bar and a floating command (a lobby's New space) or a
   * lobby's docked commands; `top`, under the top bar; `dialog`, at the
   * bottom safe area so the dialog's header stays usable. Wide windows put
   * alerts at the right edge and keep the game's command bar clear.
   */
  placement?: ToastPlacement | undefined;
  /**
   * The alerts last exactly as long as their cause (no connection, the host
   * offline) and are the page's only word on it: no close, so the reason
   * never disappears while it still holds.
   */
  persistent?: boolean | undefined;
  /**
   * On phones, where a stack spans the page, hold its height in the page's
   * flow at the call site, so the alert lies above the page's head instead
   * of over it. The room is there from the alert's first frame and stays,
   * at the height it last had, as long as the call site does, so the page
   * never moves back up when the alert leaves.
   */
  reserve?: boolean | undefined;
  dataSet?: ComponentDataSet | undefined;
};

function hostedPlacement(
  placement: ToastPlacement
): 'top' | 'dialog' | 'bottom' {
  return placement === 'top' || placement === 'dialog' ? placement : 'bottom';
}

function toastHost(
  placement: ToastPlacement,
  root: HTMLElement | undefined
): HTMLElement {
  const anchor = hostedPlacement(placement);
  const parent = root ?? document.body;
  const found = parent.querySelector<HTMLElement>(
    `[data-toast-host="${anchor}"]`
  );
  if (found !== null) return found;
  const host = document.createElement('div');
  host.className = styles['host'] ?? '';
  host.dataset['toastHost'] = anchor;
  host.dataset['placement'] = anchor;
  parent.append(host);
  return host;
}

function portalStart(stack: HTMLElement): ChildNode {
  const marker = stack.previousSibling;
  return marker === null || marker instanceof Element ? stack : marker;
}

function holdPlace(stack: Element | undefined): void {
  const host = stack?.parentElement;
  if (!(stack instanceof HTMLElement) || host == null) return;
  const others = [...host.children].filter(
    (other) => other !== stack && !other.hasAttribute('data-toast-place')
  );
  if (others.length === 0) {
    for (const place of host.querySelectorAll(':scope > [data-toast-place]'))
      place.remove();
    return;
  }
  if (stack.nextElementSibling === null) return;
  const place = document.createElement('div');
  place.dataset['toastPlace'] = '';
  if (stack.dataset['placement'] === 'above-commands')
    place.dataset['placement'] = 'above-commands';
  place.style.height = `${String(stack.offsetHeight)}px`;
  portalStart(stack).before(place);
}

function stackBottom(stack: HTMLElement): number {
  const host = stack.parentElement;
  const top = host ? host.getBoundingClientRect().top : 0;
  return top + stack.offsetTop + stack.offsetHeight;
}

function ToastReserve(props: {
  readonly when: boolean;
  readonly stack: Accessor<HTMLElement | undefined>;
}): JSX.Element {
  const held = createMemo(
    (was: boolean | undefined) => was === true || props.when
  );
  return (
    <Show when={held()}>
      <ReserveRoom stack={() => (props.when ? props.stack() : undefined)} />
    </Show>
  );
}

function ReserveRoom(props: {
  readonly stack: Accessor<HTMLElement | undefined>;
}): JSX.Element {
  const [spacer, setSpacer] = createSignal<HTMLElement>();
  const [height, setHeight] = createSignal(0);
  createEffect(
    () => ({ stack: props.stack(), spacer: spacer() }),
    ({ stack, spacer: room }) => {
      if (stack === undefined || room === undefined) return undefined;
      const measure = (): void => {
        if (!stack.isConnected) return;
        const top = room.getBoundingClientRect().top;
        setHeight(Math.max(0, Math.ceil(stackBottom(stack) - top)));
      };
      measure();
      if (typeof ResizeObserver === 'undefined') return undefined;
      const observer = new ResizeObserver(measure);
      for (const element of [stack, stack.parentElement, room.parentElement])
        if (element !== null) observer.observe(element);
      return () => observer.disconnect();
    }
  );
  return (
    <div
      ref={setSpacer}
      class={styles['reserve']}
      aria-hidden="true"
      style={{ height: `${String(height())}px` }}
      {...dataAttrs({ component: 'ToastStackReserve' })}
    />
  );
}

function alertsKey(nodes: readonly unknown[]): string {
  return nodes
    .map((node) => (node instanceof Node ? (node.textContent ?? '') : ''))
    .join('\n');
}

/**
 * `ToastStack` -- the one place a temporary alert shows: floating cards
 * over the screen, outside the page's flow, so the page (a game board above
 * all) never moves or resizes when an alert comes or goes. Stacks with the same
 * anchor (the top, the bottom, over a dialog) share one host, so two alerts
 * at once follow each other and never lie over each other. Each alert keeps
 * its own words, tone and way forward (a `Notice`'s action, an
 * `ErrorState`'s retry); the stack's close puts the alerts away until one
 * changes; an alert that dismisses itself (a `Notice` with `onDismiss`)
 * takes the stack's close away, so one alert never shows two. Above every
 * dialog's scrim. An outcome that ends a phase (a game
 * over) is a dialog instead; a control's own result stays on the control.
 *
 * @example
 * ```tsx
 * <ToastStack>
 *   <Show when={hostAway()}><Notice tone="info">…</Notice></Show>
 * </ToastStack>
 * ```
 */
export function ToastStack(props: ToastStackProps): JSX.Element {
  const nested = useContext(InToastStackContext);
  const ownDismissal = createAlertDismissalClaims();
  return (
    <Show when={!nested} fallback={props.children}>
      <InToastStackContext value={true}>
        <AlertDismissalContext value={ownDismissal}>
          <StackBody {...props} ownDismissal={ownDismissal} />
        </AlertDismissalContext>
      </InToastStackContext>
    </Show>
  );
}

function useToastSwipe(
  props: ToastStackProps & { readonly ownDismissal: AlertDismissalClaims },
  mounted: Accessor<boolean>,
  dismissFallback: () => void
) {
  const cue = useUiCue();
  return useSwipeDismiss({
    directions: () =>
      props.placement === 'top'
        ? ['up', 'left', 'right']
        : ['down', 'left', 'right'],
    enabled: () => props.persistent !== true && mounted(),
    fadeElement: true,
    config: { fallbackSpanPx: 160, minDismissPx: 56 },
    onDismiss: () => {
      cue('cancel');
      if (props.ownDismissal.claimed()) props.ownDismissal.dismissAll();
      else dismissFallback();
    },
  });
}

function createHeldPlace(mounted: Accessor<boolean>) {
  const [stack, setStack] = createSignal<HTMLElement>();
  const placed = createMemo(() => {
    const standing = mounted();
    if (standing) onCleanup(() => holdPlace(untrack(stack)));
    return standing;
  });
  return {
    mounted: placed,
    stack,
    ref: (element: HTMLElement): void => {
      setStack(element);
    },
  };
}

function createHeldAlerts(alerts: () => JSX.Element) {
  const resolved = children(() => alerts());
  const nodes = createMemo(() =>
    resolved.toArray().filter((node) => node !== null && node !== undefined)
  );
  const held = createMemo((prev: readonly unknown[] | undefined) =>
    nodes().length > 0 ? nodes() : (prev ?? [])
  );
  const key = createMemo(() => alertsKey(nodes()));
  return { nodes, held, key };
}

function SwipeItem(props: {
  readonly swipe: ReturnType<typeof useToastSwipe>;
  readonly swap: 'odd' | 'even' | undefined;
  readonly closable: boolean;
  readonly onDismiss: () => void;
  readonly children: JSX.Element;
}): JSX.Element {
  return (
    <div
      ref={props.swipe.ref}
      class={styles['item']}
      style={props.swipe.style()}
      data-swap={props.swap}
      {...props.swipe.attrs()}
    >
      {props.children}
      <Show when={props.closable}>
        <span class={styles['close']}>
          <CloseIconButton
            cue="cancel"
            onClick={() => props.onDismiss()}
            dataSet={{ testid: 'toast-dismiss' }}
          />
        </span>
      </Show>
    </div>
  );
}

type BottomChromeKind = 'bar' | 'commands' | 'commands-tools' | undefined;

type BottomChromeState = {
  readonly chrome: BottomChromeKind;
  readonly bottomActions: boolean;
};

const EMPTY_BOTTOM_CHROME: BottomChromeState = {
  chrome: undefined,
  bottomActions: false,
};

function sameBottomChrome(a: BottomChromeState, b: BottomChromeState): boolean {
  return a.chrome === b.chrome && a.bottomActions === b.bottomActions;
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

function hasVisibleMatch(root: ParentNode, selector: string): boolean {
  for (const el of root.querySelectorAll<HTMLElement>(selector)) {
    if (isElementVisible(el)) return true;
  }
  return false;
}

function detectBottomChrome(root: ParentNode): BottomChromeState {
  const hasBar = hasVisibleMatch(
    root,
    '[data-component="BottomTabBar"], [data-component="AppTabBar"], [data-component="ScreenFooter"]'
  );
  const hasCommands =
    !hasBar &&
    hasVisibleMatch(
      root,
      '[data-game-slot="controls"] [data-component="GameCommandBar"], [data-view-actions] [data-component="GameCommandBar"]'
    );
  const chrome: BottomChromeKind = hasBar
    ? 'bar'
    : hasCommands
      ? hasVisibleMatch(root, '[data-game-tools]')
        ? 'commands-tools'
        : 'commands'
      : undefined;
  return {
    chrome,
    bottomActions: hasVisibleMatch(
      root,
      '[data-bottom-actions], [data-view-actions]'
    ),
  };
}

const BOTTOM_CHROME_SELECTOR =
  '[data-component="BottomTabBar"], [data-component="AppTabBar"], [data-component="ScreenFooter"], [data-component="GameCommandBar"], [data-game-tools], [data-bottom-actions], [data-view-actions], [data-component="LiveSpacePill"][data-placement="dock"]';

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

function useBottomChrome(
  anchor: Accessor<'top' | 'dialog' | 'bottom'>,
  containedPortalHost: Accessor<HTMLElement | undefined>
) {
  const dockedPill = useAppFrameDockedPill();
  const scope = (): ParentNode =>
    containedPortalHost()?.parentElement ?? document;
  const [revision, setRevision] = createSignal(0);
  const bump = (): void => {
    setRevision((n) => n + 1);
  };
  createEffect(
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

function StackPortal(props: {
  readonly anchor: 'top' | 'dialog' | 'bottom';
  readonly stackProps: ToastStackProps & {
    readonly ownDismissal: AlertDismissalClaims;
  };
  readonly presence: ReturnType<typeof createPresence>;
  readonly place: ReturnType<typeof createHeldPlace>;
  readonly swipe: ReturnType<typeof useToastSwipe>;
  readonly swap: Accessor<'odd' | 'even' | undefined>;
  readonly held: Accessor<readonly unknown[]>;
  readonly onDismiss: () => void;
}): JSX.Element {
  const containedPortalHost = useContainedPortalHost();
  const reducedMotion = useOptionalReducedMotion();
  const { chrome, hasDockedPill } = useBottomChrome(
    () => props.anchor,
    containedPortalHost
  );
  return (
    <Portal mount={toastHost(props.anchor, containedPortalHost())}>
      <div
        class={styles['stack']}
        role="region"
        aria-label={t`Alerts`}
        aria-live="polite"
        data-reduced-motion={reducedMotion?.() ? 'true' : undefined}
        data-placement={props.stackProps.placement ?? 'bottom'}
        data-docked-pill={hasDockedPill() ? '' : undefined}
        data-bottom-chrome={chrome().chrome}
        data-bottom-actions={chrome().bottomActions ? '' : undefined}
        {...dataAttrs({ component: 'ToastStack', ...props.stackProps.dataSet })}
        ref={(element) => {
          props.presence.ref(element);
          props.place.ref(element);
        }}
        data-ending-style={endingStyleAttr(props.presence.ending())}
        inert={props.presence.ending()}
      >
        <SwipeItem
          swipe={props.swipe}
          swap={props.swap()}
          closable={
            props.stackProps.persistent !== true &&
            !props.stackProps.ownDismissal.claimed()
          }
          onDismiss={props.onDismiss}
        >
          {props.held()}
        </SwipeItem>
      </div>
    </Portal>
  );
}

function createToastSwap(
  key: Accessor<string>,
  shown: Accessor<boolean>,
  mounted: Accessor<boolean>
): Accessor<'odd' | 'even' | undefined> {
  const [swap, setSwap] = createSignal<'odd' | 'even' | undefined>(undefined);
  let lastKey: string | undefined;
  let flips = 0;
  createEffect(mounted, (isMounted) => {
    if (!isMounted) {
      lastKey = undefined;
      flips = 0;
      setSwap(undefined);
    }
  });
  createEffect(
    () => (shown() ? key() : undefined),
    (current) => {
      if (current === undefined) return;
      if (lastKey !== undefined && lastKey !== current) {
        flips += 1;
        setSwap(flips % 2 === 1 ? 'odd' : 'even');
      }
      lastKey = current;
    }
  );
  return swap;
}

function StackBody(
  props: ToastStackProps & { readonly ownDismissal: AlertDismissalClaims }
): JSX.Element {
  const active = useScreenActive();
  const alerts = createHeldAlerts(() => props.children);
  const { nodes, held, key } = alerts;
  const [dismissed, setDismissed] = createSignal<string | null>(null);
  createEffect(key, (now) => {
    if (now !== untrack(dismissed)) setDismissed(null);
  });
  const shown = (): boolean =>
    active() && nodes().length > 0 && dismissed() !== key();
  const presence = createPresence(shown);
  const swipe = useToastSwipe(props, presence.mounted, () =>
    setDismissed(key())
  );
  const swap = createToastSwap(key, shown, presence.mounted);
  const place = createHeldPlace(presence.mounted);
  return (
    <>
      <ToastReserve
        when={props.reserve === true && place.mounted()}
        stack={place.stack}
      />
      <Show
        when={
          place.mounted()
            ? hostedPlacement(props.placement ?? 'bottom')
            : undefined
        }
        keyed
      >
        {(anchor) => (
          <StackPortal
            anchor={anchor}
            stackProps={props}
            presence={presence}
            place={place}
            swipe={swipe}
            swap={swap}
            held={held}
            onDismiss={() => setDismissed(key())}
          />
        )}
      </Show>
    </>
  );
}
