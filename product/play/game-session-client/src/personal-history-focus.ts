import { commitNavigation } from '@platform/ui-semantic-client/semantic-navigation';
import type { JSX } from '@solidjs/web';
import { createUniqueId, onSettled } from 'solid-js';

const ARCHIVE = '[data-component="ScreenBodyScrollView"]';
const MAX_ANCESTOR_DEPTH = 128;

function visibleHeight(list: HTMLElement) {
  let height = list.clientHeight;
  let frame = list.parentElement;
  for (let depth = 0; depth < MAX_ANCESTOR_DEPTH && frame; depth++) {
    if (frame.clientHeight) height = Math.min(height, frame.clientHeight);
    if (frame.matches('[role="dialog"], [data-screen]')) break;
    frame = frame.parentElement;
  }
  return height;
}

function itemOffset(item: HTMLElement, list: HTMLElement) {
  let top = 0;
  let part: Element | null = item;
  for (let depth = 0; depth < MAX_ANCESTOR_DEPTH; depth++) {
    if (!(part instanceof HTMLElement) || part === list || !list.contains(part))
      break;
    top += part.offsetTop;
    part = part.offsetParent;
  }
  return top;
}

export function revealHistoryItem(item: Element | null) {
  if (
    !(item instanceof HTMLElement) ||
    item !== item.ownerDocument.activeElement
  )
    return;
  const list = item.closest<HTMLElement>('.scroll');
  if (!list?.clientHeight || list.scrollHeight <= list.clientHeight) return;
  const height = visibleHeight(list);
  const top = itemOffset(item, list);
  const bottom = top + item.offsetHeight;
  if (top < list.scrollTop || item.offsetHeight > height) list.scrollTop = top;
  else if (bottom > list.scrollTop + height) list.scrollTop = bottom - height;
}

function revealHistoryOption(root: Element) {
  const option = root.ownerDocument.activeElement;
  if (!option?.matches('[role="option"]')) return;
  const id = option.closest('[role="listbox"]')?.id;
  if (
    id &&
    root
      .querySelector('[data-view-id][aria-controls]')
      ?.getAttribute('aria-controls') === id
  )
    revealHistoryItem(option);
}

export function returnToHistory(target: HTMLElement | undefined | null) {
  if (!target?.isConnected || target.closest('[hidden], [inert]')) return;
  commitNavigation('within-page', () => undefined, {
    replacement: target,
    restoreTo: target,
  });
  revealHistoryItem(target);
}

export function archiveFrame() {
  const id = createUniqueId();
  let focused: HTMLElement | undefined;
  let top = 0;
  function Pane(props: { children: JSX.Element }) {
    onSettled(() => {
      const root = document
        .querySelector(`[data-view-id="${id}"]`)
        ?.closest('[data-screen="personal-games"]');
      const list = root?.querySelector<HTMLElement>(ARCHIVE);
      if (!root || !list) return;
      if (top > 0) list.scrollTop = top;
      if (focused?.matches(ARCHIVE)) focused = list;
      if (focused && root.contains(focused)) returnToHistory(focused);
      const follow = () => revealHistoryOption(root);
      follow();
      const remember = () => {
        const active = root.ownerDocument.activeElement;
        focused =
          active instanceof HTMLElement && root.contains(active)
            ? active
            : undefined;
        if (focused?.matches('[data-kind="history-result"]'))
          revealHistoryItem(focused);
        else follow();
      };
      const scroll = () => {
        top = list.scrollTop;
      };
      root.ownerDocument.addEventListener('focusin', remember);
      root.ownerDocument.defaultView?.addEventListener('resize', follow);
      list.addEventListener('scroll', scroll);
      return () => {
        root.ownerDocument.removeEventListener('focusin', remember);
        root.ownerDocument.defaultView?.removeEventListener('resize', follow);
        list.removeEventListener('scroll', scroll);
      };
    });
    return props.children;
  }
  return { id, Pane };
}
