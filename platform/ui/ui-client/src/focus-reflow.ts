import { spacing } from '@platform/ui-shared/scale';
import { createFrameResizeObserver } from './measure';
import { focusedElement } from './move-focus';

const MAX_DEPTH = 128;
const RING = spacing[1];

function offset(start: number, end: number, min: number, max: number) {
  if (max <= min || (start <= min && end >= max)) return 0;
  const gap = Math.min(RING, Math.max(0, (max - min - (end - start)) / 2));
  if (start < min - 0.5) return Math.floor(start - min - gap);
  if (end > max + 0.5) return Math.ceil(end - max + gap);
  return 0;
}

function padding(value: string, extent: number): number {
  const amount = Number.parseFloat(value);
  if (!Number.isFinite(amount)) return 0;
  return value.endsWith('%') ? (extent * amount) / 100 : amount;
}

// Probe where the control would land. Only pinned chrome can obscure it
// there after a scroll. Ordinary rows move along with the control.
function pinnedAt(target: HTMLElement, x: number, y: number) {
  const doc = target.ownerDocument;
  let at = doc.elementFromPoint?.(x, y);
  if (!at || target.contains(at)) return undefined;
  for (let depth = 0; at && depth < MAX_DEPTH; depth++) {
    if (at.contains(target)) break;
    const position = doc.defaultView?.getComputedStyle(at).position;
    if (position === 'sticky' || position === 'fixed')
      return at.getBoundingClientRect();
    at = at.parentElement;
  }
  return undefined;
}

function revealVertically(
  port: HTMLElement,
  target: HTMLElement,
  style: CSSStyleDeclaration
) {
  const box = target.getBoundingClientRect();
  const height = port.clientHeight;
  const start = port.getBoundingClientRect().top + port.clientTop;
  let top = start + padding(style.scrollPaddingTop, height);
  let bottom = start + height - padding(style.scrollPaddingBottom, height);
  const shift = offset(box.top, box.bottom, top, bottom);
  const x = box.left + box.width / 2;
  for (const y of [box.top + 1, box.bottom - 1]) {
    const cover = pinnedAt(target, x, y - shift);
    if (!cover) continue;
    if (cover.top - top < bottom - cover.bottom)
      top = Math.max(top, cover.bottom);
    else bottom = Math.min(bottom, cover.top);
  }
  const delta = offset(box.top, box.bottom, top, bottom);
  if (delta) port.scrollTop += delta;
}

function revealWithin(root: HTMLElement, target: HTMLElement, view: Window) {
  const bounds = target.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return;
  let port = target.parentElement;
  // An inner scroll changes the target's bounds in the next scrollport.
  for (let depth = 0; port && port !== root && depth < MAX_DEPTH; depth++) {
    const style = view.getComputedStyle(port);
    if (style.position === 'fixed' || style.position === 'sticky') break;
    if (
      (style.overflowX === 'auto' || style.overflowX === 'scroll') &&
      port.scrollWidth > port.clientWidth
    ) {
      const box = target.getBoundingClientRect();
      const left = port.getBoundingClientRect().left + port.clientLeft;
      const delta = offset(box.left, box.right, left, left + port.clientWidth);
      if (delta) port.scrollLeft += delta;
    }
    if (
      (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
      port.scrollHeight > port.clientHeight
    ) {
      revealVertically(port, target, style);
    }
    port = port.parentElement;
  }
}

/** Watch only the focused branch of this surface, including its dialogs.
 * A label can wrap above a fixed-size button without resizing the button
 * or its scrollport, so observe the intervening content as well. */
export function watchFocusReflow(root: HTMLElement) {
  const view = root.ownerDocument.defaultView;
  if (!view) return undefined;
  let target: HTMLElement | undefined;
  const reading = new Set<HTMLElement>();
  const resize = createFrameResizeObserver(view, () => {
    if (!target || !root.contains(target) || !target.isConnected) {
      release();
      return;
    }
    if (
      reading.size > 0 ||
      focusedElement(root.ownerDocument) !== target ||
      target.closest('[hidden], [inert]')
    )
      return;
    revealWithin(root, target, view);
  });
  if (!resize) return undefined;
  function release() {
    resize?.disconnect();
    reading.clear();
    target = undefined;
  }
  const follow = () => {
    release();
    const active = root.ownerDocument.activeElement;
    if (
      !(active instanceof HTMLElement) ||
      active.tabIndex < 0 ||
      active.closest('[data-component="SurfaceStackRoot"]') !== root
    )
      return;
    target = active;
    let at: HTMLElement | null = active;
    for (let depth = 0; at && depth < MAX_DEPTH; depth++) {
      resize.observe(at);
      if (at === root) break;
      at = at.parentElement;
    }
  };
  // Scrolling never requests a reveal. When someone scrolls the control
  // away, subsequent text or viewport changes leave their reading place alone.
  const onScroll = (event: Event) => {
    const port = event.target;
    if (!target || !(port instanceof HTMLElement) || !port.contains(target))
      return;
    const box = target.getBoundingClientRect();
    const frame = port.getBoundingClientRect();
    if (box.bottom <= frame.top || box.top >= frame.bottom) reading.add(port);
    else reading.delete(port);
  };
  root.addEventListener('focusin', follow, true);
  root.addEventListener('focusout', release, true);
  root.addEventListener('scroll', onScroll, { capture: true, passive: true });
  follow();
  return () => {
    release();
    root.removeEventListener('focusin', follow, true);
    root.removeEventListener('focusout', release, true);
    root.removeEventListener('scroll', onScroll, true);
  };
}
