import type { Timers } from '@platform/clock-shared/types';

const AFTER_TAP_MS = 50;
const AFTER_SCROLL_MS = 150;

function isScroller(element: Element): boolean {
  return /^(?:auto|scroll)$/.test(getComputedStyle(element).overflowY);
}

function scrollerBelow(room: Element): Element | undefined {
  const around = [...(room.parentElement?.children ?? [])];
  return around.slice(around.indexOf(room) + 1).find(isScroller);
}

function isScrolledAway(room: Element): boolean {
  for (let around = room.parentElement; around; around = around.parentElement)
    if (around.scrollTop > 0) return true;
  return false;
}

function keepContentInPlace(room: Element, giveBack: () => void): void {
  const scroller = scrollerBelow(room);
  const before = scroller?.getBoundingClientRect().top ?? 0;
  giveBack();
  if (scroller === undefined) return;
  const movedUp = before - scroller.getBoundingClientRect().top;
  scroller.scrollTop = Math.max(0, scroller.scrollTop - movedUp);
}

/**
 * Gives back the room an alert held once the alert is gone, at a moment that
 * moves nothing by surprise: after a scroll far enough for the content to stay
 * where it is, or right after the person taps.
 */
export function watchForRoomBack(args: {
  readonly room: HTMLElement;
  readonly timers: Timers;
  readonly giveBack: () => void;
}): () => void {
  const { room, timers } = args;
  const doc = room.ownerDocument;
  let timer: unknown = null;
  const wait = (ms: number, work: () => void): void => {
    timers.clearTimeout(timer);
    timer = timers.setTimeout(work, ms);
  };
  const giveBack = (): void => {
    if (!isScrolledAway(room)) keepContentInPlace(room, args.giveBack);
  };
  const onTap = (): void => wait(AFTER_TAP_MS, giveBack);
  const onScroll = ({ target }: Event): void => {
    const scroller = scrollerBelow(room);
    if (scroller === undefined || target !== scroller) return;
    wait(AFTER_SCROLL_MS, () => {
      const held =
        scroller.getBoundingClientRect().top - room.getBoundingClientRect().top;
      if (scroller.scrollTop >= held) giveBack();
    });
  };
  doc.addEventListener('pointerup', onTap, true);
  doc.addEventListener('scroll', onScroll, true);
  return () => {
    timers.clearTimeout(timer);
    doc.removeEventListener('pointerup', onTap, true);
    doc.removeEventListener('scroll', onScroll, true);
  };
}
