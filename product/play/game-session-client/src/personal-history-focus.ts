import { commitNavigation } from '@platform/ui-semantic-client/semantic-navigation';
import type { JSX } from '@solidjs/web';
import { createUniqueId, onSettled } from 'solid-js';

const ARCHIVE = '[data-component="ScreenBodyScrollView"]';

export function revealHistoryItem(item: Element | null) {
  if (
    !(item instanceof HTMLElement) ||
    item !== item.ownerDocument.activeElement
  )
    return;
  const list = item.closest<HTMLElement>('.scroll');
  if (!list?.clientHeight) return;
  let top = 0;
  let part: Element | null = item;
  while (part instanceof HTMLElement && part !== list && list.contains(part)) {
    top += part.offsetTop;
    part = part.offsetParent;
  }
  const bottom = top + item.offsetHeight;
  if (top < list.scrollTop || item.offsetHeight > list.clientHeight)
    list.scrollTop = top;
  else if (bottom > list.scrollTop + list.clientHeight)
    list.scrollTop = bottom - list.clientHeight;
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
      const remember = () => {
        const active = root.ownerDocument.activeElement;
        focused =
          active instanceof HTMLElement && root.contains(active)
            ? active
            : undefined;
        if (focused?.matches('[data-kind="history-result"]'))
          revealHistoryItem(focused);
      };
      const scroll = () => {
        top = list.scrollTop;
      };
      root.ownerDocument.addEventListener('focusin', remember);
      list.addEventListener('scroll', scroll);
      return () => {
        root.ownerDocument.removeEventListener('focusin', remember);
        list.removeEventListener('scroll', scroll);
      };
    });
    return props.children;
  }
  return { id, Pane };
}
