import { isDisabled, tabIndexOf } from '@platform/a11y-shared/focus';
import { useDisplayRefresh } from '@platform/clock-client/display-refresh';
import {
  afterPaint,
  type FramePort,
  useOptionalFramePort,
  useOptionalTimers,
} from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import type { Timers } from '@platform/clock-shared/types';
import {
  ScreenActivityContext,
  useScreenActive,
} from '@platform/solid-context-client/screen-activity';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  createMemo,
  createSignal,
  onCleanup,
  Show,
  useContext,
} from 'solid-js';
import { focusedElement } from '../move-focus';
import { useOptionalNavigationTransition } from '../navigation-transition';
import { flushPendingSettle } from '../observe-element-resize';
import { useStageReady } from '../screen-slot';
import { FreezeThemeLayout } from '../theme-context/index';
import {
  buildKeepAlivePaneStyle,
  keepAlivePaneClasses,
  resolveUnderlayState,
  type UnderlayVisualState,
  useKeepAliveTransitions,
  useUnderlaySwipeDriver,
} from './keep-alive-motion';

export { useScreenActive } from '@platform/solid-context-client/screen-activity';

export type KeepAlivePaneProps = {
  readonly active: Accessor<boolean>;
  readonly paneId: string;
  /**
   * `'viewport'` (default) bounds the pane to its flex container so internal
   * scrollers overflow; `'content'` grows to content height inside a scrolling
   * ancestor such as `SpaceShell`'s scrollable stage.
   */
  readonly size?: 'viewport' | 'content' | undefined;
  /**
   * Whether this retained pane sits directly beneath the currently active
   * foreground screen (for native push/pop parallax and interactive edge-back
   * swipe preview).
   */
  readonly underlayFor?: Accessor<boolean> | undefined;
  /**
   * Explicit transition phase driven by an enclosing {@link ScreenStackDeck}
   * so local root/detail transitions share the exact same underlay/scrim layer.
   */
  readonly deckPhase?: Accessor<'pushLeaving' | 'popReturning' | undefined>;
  readonly children: JSX.Element;
};

const ScreenUnderlayContext = createContext<Accessor<boolean>>(() => false);

function useKeepAliveState(props: KeepAlivePaneProps) {
  const parentActive = useScreenActive();
  const parentUnderlay = useContext(ScreenUnderlayContext);
  const isActive = createMemo(() => parentActive() && props.active());
  const nav = useOptionalNavigationTransition();
  const routeMotion = useKeepAliveTransitions({
    isActive,
    paneId: () => props.paneId,
    hasUnderlay: () => props.underlayFor !== undefined,
  });
  const phase = () => props.deckPhase?.() ?? routeMotion.phase();
  const underlayState = (): UnderlayVisualState =>
    resolveUnderlayState({
      isActive: isActive(),
      isUnderlay: props.underlayFor?.() === true,
      phase: phase(),
      pushPhase: nav?.pushPhase(),
      swipe: nav?.swipe(),
      deckPhase: props.deckPhase?.(),
    });
  const presentation = () => {
    const swipePres = nav?.swipe().presentation;
    if (
      underlayState() === 'swiping' ||
      underlayState() === 'settling' ||
      underlayState() === 'dismissing'
    ) {
      return swipePres ?? 'stack';
    }
    return routeMotion.presentation();
  };
  return { isActive, parentUnderlay, phase, presentation, underlayState };
}

/**
 * Keeps a top-level screen mounted in the DOM when inactive so switching back
 * preserves local state while display subscriptions can pause.
 */
export function KeepAlivePane(props: KeepAlivePaneProps): JSX.Element {
  const { isActive, parentUnderlay, phase, presentation, underlayState } =
    useKeepAliveState(props);
  const activity = { active: isActive, refresh: useDisplayRefresh() };
  const contentSized = () => props.size === 'content';
  const [paneEl, setPaneEl] = createSignal<HTMLDivElement>();
  const [scrimEl, setScrimEl] = createSignal<HTMLDivElement>();
  useUnderlaySwipeDriver({
    pane: paneEl,
    scrim: scrimEl,
    state: underlayState,
    presentation,
  });
  const backdropVisible = (): boolean =>
    underlayState() !== undefined || phase() === 'popLeaving';
  const shown = (): boolean =>
    isActive() || backdropVisible() || (parentUnderlay() && props.active());
  return (
    <div
      ref={setPaneEl}
      class={keepAlivePaneClasses({
        contentSized: contentSized(),
        backdropVisible: backdropVisible(),
        underlay: underlayState(),
        phase: phase(),
        presentation: presentation(),
      })}
      style={buildKeepAlivePaneStyle({
        shown: shown(),
        contentSized: contentSized(),
      })}
      hidden={!shown()}
      inert={!isActive()}
      aria-hidden={isActive() ? undefined : 'true'}
      data-tab-pane={props.paneId}
      data-tab-active={isActive() ? 'true' : 'false'}
      data-underlay-state={underlayState()}
      data-underlay-presentation={
        underlayState() !== undefined ? presentation() : undefined
      }
    >
      <ScreenUnderlayContext
        value={() => backdropVisible() || parentUnderlay()}
      >
        <ScreenActivityContext value={activity}>
          <FreezeThemeLayout active={isActive}>
            {props.children}
          </FreezeThemeLayout>
        </ScreenActivityContext>
      </ScreenUnderlayContext>
      <Show when={underlayState() !== undefined || phase() === 'popReturning'}>
        <div ref={setScrimEl} class="screenUnderlayScrim" aria-hidden="true" />
      </Show>
    </div>
  );
}

type LiveScreen = {
  readonly root: HTMLElement;
  readonly id: () => string;
  readonly tracked: Tracked;
};

type RememberedPlace = {
  readonly index: number | undefined;
  readonly ref?: WeakRef<Element> | undefined;
  readonly control?: NamedControl | undefined;
};

type NamedControl = {
  readonly tag: string;
  readonly role: string | null;
  readonly label: string;
};

type ScreenFocusMemory = {
  readonly places: Map<string, RememberedPlace>;
  readonly live: LiveScreen[];
  readonly frame: FramePort | undefined;
  readonly timers: Timers | undefined;
  pending: boolean;
  building: number;
  stopHandOver: (() => void) | undefined;
};

const ScreenFocusContext = createContext<ScreenFocusMemory | null>(null);

function scheduleHandOver(memory: ScreenFocusMemory): void {
  if (memory.frame?.synchronizedWithPaint && memory.timers !== undefined) {
    memory.stopHandOver?.();
    memory.stopHandOver = afterPaint(memory.frame, memory.timers, () => {
      memory.stopHandOver = undefined;
      handOver(memory);
    });
    return;
  }
  queueMicrotask(() => handOver(memory));
}

/**
 * Where the keyboard goes when one screen replaces another (WCAG 2.4.3 Focus
 * Order). When a navigation takes away the element the keyboard was on, the
 * keyboard would drop to the start of the page; instead the screen that
 * replaced it takes the keyboard — back on the control the person left it
 * from when they return to a screen, else on the screen's title. The first
 * screen of the app, and a screen shown while the keyboard stays put (a tab
 * switch leaves it on the tab), leave the keyboard alone.
 *
 * {@link ScreenFocusProvider} (mounted by `AppFrame`) holds what each screen
 * remembers; without it `ScreenBase` manages no focus.
 */
export function ScreenFocusProvider(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const frame = useOptionalFramePort();
  const timers = useOptionalTimers();
  const memory: ScreenFocusMemory = {
    places: new Map(),
    live: [],
    frame,
    timers,
    pending: false,
    building: 0,
    stopHandOver: undefined,
  };
  onCleanup(() => {
    memory.stopHandOver?.();
    memory.stopHandOver = undefined;
  });
  return (
    <ScreenFocusContext value={memory}>{props.children}</ScreenFocusContext>
  );
}

function keyboardLost(document: Document): boolean {
  const active = focusedElement(document);
  return active === null || active === document.body || !active.isConnected;
}

function keyboardStranded(document: Document): boolean {
  return (
    keyboardLost(document) ||
    focusedElement(document)?.closest('[inert], [hidden]') != null
  );
}

function titleOf(root: HTMLElement): HTMLElement {
  const titleId = root.getAttribute('aria-labelledby');
  const title =
    root.querySelector<HTMLElement>('h1') ??
    (titleId === null ? null : root.ownerDocument.getElementById(titleId)) ??
    root;
  if (!title.hasAttribute('tabindex')) title.setAttribute('tabindex', '-1');
  title.classList.add('screenFocusTarget');
  return title;
}

function focusableElement(
  element: Element | undefined
): HTMLElement | SVGElement | undefined {
  if (element instanceof HTMLElement || element instanceof SVGElement)
    return element;
  return undefined;
}

const FOCUSABLE_CANDIDATES =
  'a[href], area[href], button, input:not([type="hidden"]), select, textarea, iframe, audio[controls], video[controls], summary, [tabindex], [contenteditable]';

const MAX_ANCESTOR_DEPTH = 128;

function hiddenInside(root: Element, element: Element): boolean {
  let node: Element | null = element;
  for (
    let depth = 0;
    node !== null && node !== root && depth < MAX_ANCESTOR_DEPTH;
    depth++
  ) {
    if (node.hasAttribute('hidden') || node.hasAttribute('inert')) return true;
    node = node.parentElement;
  }
  return false;
}

function eligibleTabIndex(
  root: HTMLElement,
  element: Element,
  positiveOnly: boolean
): number | undefined {
  if (positiveOnly && !element.hasAttribute('tabindex')) return undefined;
  const priority = tabIndexOf(element) ?? -1;
  if (priority < (positiveOnly ? 1 : 0)) return undefined;
  if (isDisabled(element) || hiddenInside(root, element)) return undefined;
  return priority;
}

function focusOrderThrough(
  root: HTMLElement,
  wanted: Element | number
): Element[] {
  const positive: { element: Element; priority: number }[] = [];
  const ordinary: Element[] = [];
  let reachedPosition = false;
  const visit = (element: Element): void => {
    const priority = eligibleTabIndex(root, element, reachedPosition);
    if (priority === undefined) return;
    if (priority > 0) positive.push({ element, priority });
    else ordinary.push(element);
    if (wanted === element || wanted === positive.length + ordinary.length - 1)
      reachedPosition = true;
  };
  visit(root);
  for (const element of root.querySelectorAll(FOCUSABLE_CANDIDATES))
    visit(element);
  if (positive.length === 0) return ordinary;
  return positive
    .sort((a, b) => a.priority - b.priority)
    .map((stop) => stop.element)
    .concat(ordinary);
}

function controlLabel(element: Element) {
  return (
    element.getAttribute('aria-label') ??
    (element.getAttribute('role') === 'tab' ? element.textContent.trim() : null)
  );
}

function namedStop(root: HTMLElement, control: NamedControl) {
  let match: Element | undefined;
  const selector = control.role === 'tab' ? '[role="tab"]' : '[aria-label]';
  for (const element of root.querySelectorAll(selector)) {
    if (
      element.localName !== control.tag ||
      element.getAttribute('role') !== control.role ||
      controlLabel(element) !== control.label ||
      eligibleTabIndex(root, element, false) === undefined
    )
      continue;
    if (match) return undefined;
    match = element;
  }
  return match;
}

function rememberControl(root: HTMLElement, target: Element) {
  const label = controlLabel(target);
  if (!label) return undefined;
  const control = {
    tag: target.localName,
    role: target.getAttribute('role'),
    label,
  };
  return namedStop(root, control) === target ? control : undefined;
}

function resolveRememberedTarget(
  root: HTMLElement,
  place: RememberedPlace | undefined
): HTMLElement | SVGElement | undefined {
  if (place === undefined) return undefined;
  const saved = place.ref?.deref();
  if (
    saved !== undefined &&
    saved.isConnected &&
    root.contains(saved) &&
    eligibleTabIndex(root, saved, false) !== undefined
  ) {
    return focusableElement(saved);
  }
  if (!saved?.isConnected && place.control) {
    const replacement = namedStop(root, place.control);
    if (replacement) return focusableElement(replacement);
  }
  if (place.index === undefined) return undefined;
  return focusableElement(focusOrderThrough(root, place.index)[place.index]);
}

function handOver(memory: ScreenFocusMemory): void {
  if (!memory.pending || memory.building > 0) return;
  const screen = memory.live.findLast((live) => live.root.isConnected);
  if (screen === undefined) return;
  memory.pending = false;
  if (!keyboardStranded(screen.root.ownerDocument)) return;
  const place = memory.places.get(screen.id());
  const remembered = resolveRememberedTarget(screen.root, place);
  const target =
    remembered !== undefined && place !== undefined
      ? remembered
      : titleOf(screen.root);
  flushPendingSettle(screen.root.ownerDocument.defaultView);
  if (remembered !== undefined && place !== undefined) {
    screen.tracked.lastTarget = remembered;
    screen.tracked.lastIndex =
      remembered === place.ref?.deref() ? place.index : undefined;
  }
  target.focus({ preventScroll: true });
}

type Tracked = {
  lastTarget: Element | undefined;
  lastIndex: number | undefined;
  holding: boolean;
};

function trackKeyboard(root: HTMLElement, tracked: Tracked): () => void {
  const onFocusIn = (event: FocusEvent): void => {
    tracked.holding = true;
    const target = event.target;
    if (!(target instanceof Element)) return;
    if ((tabIndexOf(target) ?? -1) < 0 && target.getAttribute('role') !== 'tab')
      return;
    if (tracked.lastTarget !== target) {
      tracked.lastTarget = target;
      tracked.lastIndex = undefined;
    }
  };
  const onFocusOut = (event: FocusEvent): void => {
    const next = event.relatedTarget;
    if (next instanceof Node && !root.contains(next)) tracked.holding = false;
  };
  root.addEventListener('focusin', onFocusIn);
  root.addEventListener('focusout', onFocusOut);
  return () => {
    root.removeEventListener('focusin', onFocusIn);
    root.removeEventListener('focusout', onFocusOut);
  };
}

function rememberPlace(
  root: HTMLElement,
  tracked: Tracked
): RememberedPlace | undefined {
  const target = tracked.lastTarget;
  if (target === undefined) return undefined;
  const ref = typeof WeakRef === 'function' ? new WeakRef(target) : undefined;
  if (!root.contains(target)) return ref && { ref, index: undefined };
  const index =
    tracked.lastIndex ?? focusOrderThrough(root, target).indexOf(target);
  if (index < 0) return undefined;
  return {
    index,
    ref,
    control: rememberControl(root, target),
  };
}

export function useScreenFocus(
  root: () => HTMLElement | undefined,
  screenId: () => string
): void {
  const memory = useContext(ScreenFocusContext);
  if (memory === null) return;
  const active = useScreenActive();
  createSteadyEffect(
    () => ({ isActive: active(), element: root() }),
    ({ isActive, element }) => {
      if (!isActive || element === undefined) return undefined;
      const tracked: Tracked = {
        lastTarget: undefined,
        lastIndex: undefined,
        holding: false,
      };
      const detach = trackKeyboard(element, tracked);
      const screen: LiveScreen = { root: element, id: screenId, tracked };
      memory.live.push(screen);
      scheduleHandOver(memory);
      return () => {
        detach();
        const index = memory.live.indexOf(screen);
        if (index >= 0) memory.live.splice(index, 1);
        const place = rememberPlace(element, tracked);
        if (place === undefined) memory.places.delete(screenId());
        else memory.places.set(screenId(), place);
        const inApp = !keyboardLost(element.ownerDocument);
        if (!tracked.holding && !inApp) return;
        memory.pending = true;
        scheduleHandOver(memory);
      };
    }
  );
}

export function useStagedScreen(): Accessor<boolean> {
  const memory = useContext(ScreenFocusContext);
  const active = useScreenActive();
  const built = useStageReady('after-controls');
  createSteadyEffect(
    () => active() && !built(),
    (building) => {
      if (!building || memory === null) return undefined;
      memory.building += 1;
      return () => {
        memory.building -= 1;
        if (memory.pending) scheduleHandOver(memory);
      };
    }
  );
  return built;
}
