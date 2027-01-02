// @io-wall-ok timers

const INTERACTIVE_SELECTOR =
  '.clickable, .btn, .fab, .chip, [data-press-feedback], [data-component="AppBarItem"], [data-component="LiveSpacePill"]';
const SCROLL_PRESS_DELAY_MS = 45;
const MIN_TAP_HIGHLIGHT_MS = 90;
const MOVE_CANCEL_PX = 8;

type DocRef = {
  count: number;
  readonly dispose: () => void;
};

const installedDocs = new WeakMap<Document, DocRef>();

function isElementDisabled(el: HTMLElement): boolean {
  return (
    el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true'
  );
}

function insideOverflowingScroller(el: HTMLElement): boolean {
  const scroller = el.closest<HTMLElement>('.scroll');
  if (scroller === null) return false;
  return (
    scroller.scrollHeight > scroller.clientHeight + 1 ||
    scroller.scrollWidth > scroller.clientWidth + 1
  );
}

function clearPressed(el: HTMLElement | null): void {
  el?.removeAttribute('data-touch-pressed');
}

function findActiveScroller(doc: Document): HTMLElement | null {
  const modalScrollers = doc.querySelectorAll<HTMLElement>(
    '[role="dialog"] .scroll, [data-modal-placement] .scroll, [data-component="ModalContent"] .scroll'
  );
  for (let i = modalScrollers.length - 1; i >= 0; i -= 1) {
    const candidate = modalScrollers[i];
    if (
      candidate !== undefined &&
      candidate.scrollTop > 0 &&
      candidate.closest('[hidden], [inert]') === null
    ) {
      return candidate;
    }
  }
  for (const scroller of doc.querySelectorAll<HTMLElement>('.scroll')) {
    if (
      scroller.scrollTop > 0 &&
      scroller.closest('[hidden], [inert], [data-tab-active="false"]') === null
    ) {
      return scroller;
    }
  }
  return null;
}

export function scrollTopActiveScroller(
  doc: Document,
  behavior: ScrollBehavior
): boolean {
  const scroller = findActiveScroller(doc);
  if (scroller === null) return false;
  if (typeof scroller.scrollTo === 'function') {
    scroller.scrollTo({ top: 0, behavior });
  } else {
    scroller.scrollTop = 0;
  }
  return true;
}

type TouchPressTracker = {
  pointerId: number | null;
  target: HTMLElement | null;
  startX: number;
  startY: number;
  moved: boolean;
  shown: boolean;
  delayTimer: ReturnType<typeof setTimeout> | null;
  releaseTimer: ReturnType<typeof setTimeout> | null;
  releaseTarget: HTMLElement | null;
};

function createTouchPressTracker(): TouchPressTracker {
  return {
    pointerId: null,
    target: null,
    startX: 0,
    startY: 0,
    moved: false,
    shown: false,
    delayTimer: null,
    releaseTimer: null,
    releaseTarget: null,
  };
}

function clearTimers(state: TouchPressTracker): void {
  if (state.delayTimer !== null) {
    globalThis.clearTimeout(state.delayTimer);
    state.delayTimer = null;
  }
}

function clearRelease(state: TouchPressTracker): void {
  if (state.releaseTimer !== null) {
    globalThis.clearTimeout(state.releaseTimer);
    state.releaseTimer = null;
  }
  clearPressed(state.releaseTarget);
  state.releaseTarget = null;
}

function cancelActive(state: TouchPressTracker): void {
  clearTimers(state);
  clearPressed(state.target);
  state.pointerId = null;
  state.target = null;
  state.moved = false;
  state.shown = false;
}

function handleTouchPointerDown(
  state: TouchPressTracker,
  event: PointerEvent
): void {
  if (event.pointerType !== 'touch' || !event.isPrimary) return;
  const raw = event.target;
  const target =
    raw instanceof Element
      ? raw.closest<HTMLElement>(INTERACTIVE_SELECTOR)
      : null;
  if (target === null || isElementDisabled(target)) return;
  cancelActive(state);
  clearRelease(state);
  state.pointerId = event.pointerId;
  state.target = target;
  state.startX = event.clientX;
  state.startY = event.clientY;
  if (!insideOverflowingScroller(target)) {
    target.setAttribute('data-touch-pressed', 'true');
    state.shown = true;
    return;
  }
  state.delayTimer = globalThis.setTimeout(() => {
    state.delayTimer = null;
    if (state.target === target && !state.moved) {
      target.setAttribute('data-touch-pressed', 'true');
      state.shown = true;
    }
  }, SCROLL_PRESS_DELAY_MS);
}

function handleTouchPointerMove(
  state: TouchPressTracker,
  event: PointerEvent
): void {
  if (state.pointerId !== event.pointerId || state.target === null) return;
  const dx = event.clientX - state.startX;
  const dy = event.clientY - state.startY;
  if (dx * dx + dy * dy <= MOVE_CANCEL_PX * MOVE_CANCEL_PX) return;
  state.moved = true;
  clearTimers(state);
  clearPressed(state.target);
  state.shown = false;
}

function handleTouchPointerUp(
  state: TouchPressTracker,
  event: PointerEvent
): void {
  if (state.pointerId !== event.pointerId) return;
  const target = state.target;
  const moved = state.moved;
  const shown = state.shown;
  clearTimers(state);
  state.pointerId = null;
  state.target = null;
  state.moved = false;
  state.shown = false;
  if (target === null || moved) {
    clearPressed(target);
    return;
  }
  if (!shown) target.setAttribute('data-touch-pressed', 'true');
  clearRelease(state);
  state.releaseTarget = target;
  state.releaseTimer = globalThis.setTimeout(() => {
    state.releaseTimer = null;
    clearPressed(state.releaseTarget);
    state.releaseTarget = null;
  }, MIN_TAP_HIGHLIGHT_MS);
}

function handleStatusBarTap(doc: Document): void {
  const view = doc.defaultView;
  const reduced =
    doc.querySelector('[data-reduced-motion="true"]') !== null ||
    (view !== null &&
      typeof view.matchMedia === 'function' &&
      view.matchMedia('(prefers-reduced-motion: reduce)').matches);
  scrollTopActiveScroller(doc, reduced ? 'instant' : 'smooth');
}

function createDocumentController(doc: Document): () => void {
  const state = createTouchPressTracker();
  const unlockTouchActive = (): void => undefined;
  const onPointerDown = (event: PointerEvent): void =>
    handleTouchPointerDown(state, event);
  const onPointerMove = (event: PointerEvent): void =>
    handleTouchPointerMove(state, event);
  const onPointerUp = (event: PointerEvent): void =>
    handleTouchPointerUp(state, event);
  const onPointerCancel = (event: PointerEvent): void => {
    if (state.pointerId === event.pointerId) cancelActive(state);
  };
  const onScroll = (): void => {
    if (state.target === null) return;
    state.moved = true;
    clearTimers(state);
    clearPressed(state.target);
    state.shown = false;
  };
  const onStatusBarTap = (): void => handleStatusBarTap(doc);
  const passiveCapture = { capture: true, passive: true } as const;
  doc.addEventListener('touchstart', unlockTouchActive, { passive: true });
  doc.addEventListener('pointerdown', onPointerDown, passiveCapture);
  doc.addEventListener('pointermove', onPointerMove, passiveCapture);
  doc.addEventListener('pointerup', onPointerUp, passiveCapture);
  doc.addEventListener('pointercancel', onPointerCancel, passiveCapture);
  doc.addEventListener('scroll', onScroll, passiveCapture);
  doc.defaultView?.addEventListener('app:status-bar-tap', onStatusBarTap);
  return () => {
    cancelActive(state);
    clearRelease(state);
    doc.removeEventListener('touchstart', unlockTouchActive);
    doc.removeEventListener('pointerdown', onPointerDown, true);
    doc.removeEventListener('pointermove', onPointerMove, true);
    doc.removeEventListener('pointerup', onPointerUp, true);
    doc.removeEventListener('pointercancel', onPointerCancel, true);
    doc.removeEventListener('scroll', onScroll, true);
    doc.defaultView?.removeEventListener('app:status-bar-tap', onStatusBarTap);
  };
}

export function installNativeTouchFeedback(doc: Document): () => void {
  const existing = installedDocs.get(doc);
  if (existing !== undefined) {
    existing.count += 1;
    return () => {
      existing.count -= 1;
      if (existing.count <= 0) {
        installedDocs.delete(doc);
        existing.dispose();
      }
    };
  }
  const entry: DocRef = {
    count: 1,
    dispose: createDocumentController(doc),
  };
  installedDocs.set(doc, entry);
  return () => {
    entry.count -= 1;
    if (entry.count <= 0) {
      installedDocs.delete(doc);
      entry.dispose();
    }
  };
}
