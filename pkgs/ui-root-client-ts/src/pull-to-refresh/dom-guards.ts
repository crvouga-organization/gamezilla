import type { useOptionalTimers } from '@pkgs/clock-client-ts/solid';

const MAX_ANCESTOR_DEPTH = 32;
const SCROLL_TOP_TOLERANCE_PX = 1;

const IGNORED_SELECTOR =
  'input, textarea, select, [contenteditable="true"], [role="slider"], [draggable="true"], [data-pull-refresh-ignore], [data-swipe-ignore], [data-game-board], canvas';
const OVERLAY_SELECTOR =
  '[data-component="ModalContent"], [data-component="Popover"], [data-component="ContextMenu"], [data-component="FloatingPanel"]';

type TimersApi = ReturnType<typeof useOptionalTimers>;

export function capturePointerSafely(el: HTMLElement, pointerId: number): void {
  if (typeof el.setPointerCapture !== 'function') return;
  try {
    el.setPointerCapture(pointerId);
  } catch {
    return;
  }
}

export function releasePointerSafely(el: HTMLElement, pointerId: number): void {
  if (typeof el.releasePointerCapture !== 'function') return;
  try {
    el.releasePointerCapture(pointerId);
  } catch {
    return;
  }
}

export function isMouseOnScrollbar(
  host: HTMLElement,
  event: PointerEvent
): boolean {
  if (event.pointerType !== 'mouse' || host.clientWidth <= 0) return false;
  const rect = host.getBoundingClientRect();
  return (
    rect.width > host.clientWidth &&
    event.clientX >= rect.left + host.clientWidth
  );
}

function isMouseSelectableText(node: Element, pointerType: string): boolean {
  if (pointerType !== 'mouse') return false;
  const view = node.ownerDocument.defaultView;
  if (view === null) return false;
  return view.getComputedStyle(node).userSelect === 'text';
}

export function isPullIgnoredTarget(
  target: EventTarget | null,
  host: HTMLElement,
  pointerType: string
): boolean {
  let node: Element | null = target instanceof Element ? target : null;
  for (let depth = 0; depth < MAX_ANCESTOR_DEPTH && node !== null; depth += 1) {
    if (node.matches(IGNORED_SELECTOR)) return true;
    if (node !== host && node.matches(OVERLAY_SELECTOR)) return true;
    if (isMouseSelectableText(node, pointerType)) return true;
    if (node === host) return false;
    node = node.parentElement;
  }
  return false;
}

export function canEngageAtScrollTop(
  target: EventTarget | null,
  host: HTMLElement
): boolean {
  if (host.scrollTop > SCROLL_TOP_TOLERANCE_PX) return false;
  let node: HTMLElement | null =
    target instanceof HTMLElement
      ? target
      : target instanceof Node
        ? target.parentElement
        : null;
  for (let depth = 0; depth < MAX_ANCESTOR_DEPTH && node !== null; depth += 1) {
    if (node.scrollTop > SCROLL_TOP_TOLERANCE_PX) return false;
    if (node === host) return true;
    node = node.parentElement;
  }
  return true;
}

export function suppressNextClick(
  doc: Document,
  timers: TimersApi
): () => void {
  let stopTimer: (() => void) | null = null;
  let active = true;
  const blockClick = (event: MouseEvent): void => {
    event.preventDefault();
    event.stopPropagation();
    active = false;
    stopTimer?.();
    stopTimer = null;
  };
  doc.addEventListener('click', blockClick, { capture: true, once: true });
  const finish = (): void => {
    if (!active) return;
    active = false;
    stopTimer = null;
    doc.removeEventListener('click', blockClick, true);
  };
  if (timers !== undefined) {
    const id = timers.setTimeout(finish, 0);
    stopTimer = () => timers.clearTimeout(id);
  } else {
    queueMicrotask(finish);
  }
  return () => {
    active = false;
    doc.removeEventListener('click', blockClick, true);
    stopTimer?.();
    stopTimer = null;
  };
}
