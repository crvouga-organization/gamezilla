import { spacing } from '@platform/ui-shared/scale';
import { createFrameResizeObserver } from './measure';
import { focusedElement } from './move-focus';

const MAX_DEPTH = 128;
const RING = spacing[1];

function offset(start: number, end: number, min: number, max: number) {
  if (max <= min) return 0;
  const spare = max - min - (end - start);
  if (spare < 0) {
    if (start > min + 0.5) return Math.ceil(start - min);
    if (end < max - 0.5) return Math.floor(end - max);
    return 0;
  }
  const gap = Math.min(RING, spare / 2);
  if (start < min - 0.5) return Math.floor(start - min - gap);
  if (end > max + 0.5) return Math.ceil(end - max + gap);
  return 0;
}

function padding(value: string, extent: number): number {
  const amount = Number.parseFloat(value);
  if (!Number.isFinite(amount)) return 0;
  return value.endsWith('%') ? (extent * amount) / 100 : amount;
}

function pinnedAt(target: HTMLElement, x: number, y: number) {
  const doc = target.ownerDocument;
  let at = doc.elementFromPoint(x, y);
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

function revealHorizontally(
  port: HTMLElement,
  target: HTMLElement,
  style: CSSStyleDeclaration
) {
  const box = target.getBoundingClientRect();
  const width = port.clientWidth;
  const left = port.getBoundingClientRect().left + port.clientLeft;
  const delta = offset(
    box.left,
    box.right,
    left + padding(style.scrollPaddingLeft, width),
    left + width - padding(style.scrollPaddingRight, width)
  );
  if (delta) port.scrollLeft += delta;
}

function scrollable(overflow: string) {
  return overflow === 'auto' || overflow === 'scroll';
}

function focusRange(port: HTMLElement, target: HTMLElement) {
  const { clientWidth, clientHeight, scrollWidth, scrollHeight } = port;
  const frame = port.getBoundingClientRect();
  const box = target.getBoundingClientRect();
  const left = box.left - frame.left - port.clientLeft + port.scrollLeft;
  const top = box.top - frame.top - port.clientTop + port.scrollTop;
  return () => {
    const x = left - port.scrollLeft;
    const y = top - port.scrollTop;
    if (
      port.clientHeight !== clientHeight ||
      port.clientWidth !== clientWidth ||
      port.scrollHeight !== scrollHeight ||
      port.scrollWidth !== scrollWidth
    )
      return undefined;
    return (
      x >= clientWidth ||
      x + box.width <= 0 ||
      y >= clientHeight ||
      y + box.height <= 0
    );
  };
}

type ScrollRanges = Map<HTMLElement, ReturnType<typeof focusRange>>;

function revealInPort(
  port: HTMLElement,
  target: HTMLElement,
  style: CSSStyleDeclaration,
  ranges: ScrollRanges
) {
  const x = scrollable(style.overflowX) && port.scrollWidth > port.clientWidth;
  const y =
    scrollable(style.overflowY) && port.scrollHeight > port.clientHeight;
  if (!x && !y) return;
  if (x) revealHorizontally(port, target, style);
  if (y) revealVertically(port, target, style);
  ranges.set(port, focusRange(port, target));
}

function revealWithin(
  root: HTMLElement,
  target: HTMLElement,
  view: Window,
  ranges: ScrollRanges
) {
  const bounds = target.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return;
  let port = target.parentElement;
  ranges.clear();
  for (let depth = 0; port && port !== root && depth < MAX_DEPTH; depth++) {
    const style = view.getComputedStyle(port);
    revealInPort(port, target, style, ranges);
    if (style.position === 'fixed' || style.position === 'sticky') break;
    port = port.parentElement;
  }
}

function observeBranch(
  root: HTMLElement,
  observer: Pick<ResizeObserver, 'observe'>
) {
  const active = root.ownerDocument.activeElement;
  if (
    !(active instanceof HTMLElement) ||
    (active.tabIndex < 0 && active.getAttribute('role') !== 'tab') ||
    active.closest('[data-component="SurfaceStackRoot"]') !== root
  )
    return undefined;
  let at: HTMLElement | null = active;
  for (let depth = 0; at && depth < MAX_DEPTH; depth++) {
    observer.observe(at);
    if (at === root) break;
    at = at.parentElement;
  }
  return active;
}

export function watchFocusReflow(root: HTMLElement) {
  const view = root.ownerDocument.defaultView;
  if (!view) return undefined;
  let target: HTMLElement | undefined;
  const reading = new Set<HTMLElement>();
  const ranges: ScrollRanges = new Map();
  const resize = createFrameResizeObserver(view, () => {
    if (!target || !root.contains(target) || !target.isConnected) {
      release();
      return;
    }
    if (
      focusedElement(root.ownerDocument) !== target ||
      target.closest('[hidden], [inert]')
    )
      return;
    if (reading.size > 0) {
      for (const port of reading) ranges.set(port, focusRange(port, target));
      return;
    }
    revealWithin(root, target, view, ranges);
  });
  if (!resize) return undefined;
  function release() {
    resize?.disconnect();
    reading.clear();
    ranges.clear();
    target = undefined;
  }
  const follow = () => {
    release();
    target = observeBranch(root, resize);
  };
  const onScroll = (event: Event) => {
    const port = event.target;
    if (!(port instanceof HTMLElement)) return;
    const away = ranges.get(port)?.();
    if (away === undefined) return;
    if (away) reading.add(port);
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
