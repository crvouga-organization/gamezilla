import { commitNavigation } from '@platform/ui-semantic-client/semantic-navigation';

const ITEM = '[data-inbox-item]';
const OPEN = '[data-inbox-open]';

function rows(root: ParentNode) {
  return [...root.querySelectorAll<HTMLElement>(ITEM)];
}

function reveal(target: HTMLElement) {
  if (target !== target.ownerDocument.activeElement) return;
  target.scrollIntoView?.({
    block: 'nearest',
    inline: 'nearest',
    behavior: 'instant',
  });
}

function returnTo(list: HTMLElement, target: HTMLElement | undefined | null) {
  if (!list.isConnected || list.closest('[hidden], [inert]')) return;
  const next =
    target ??
    list
      .closest('[data-screen]')
      ?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
  if (!next) return;
  commitNavigation('within-page', () => undefined, {
    replacement: list,
    restoreTo: next,
  });
  reveal(next);
}

function rememberRow(list: HTMLElement, item: HTMLElement) {
  const id = item.dataset['inboxItem'];
  const position = rows(list).indexOf(item);
  const trigger = list.ownerDocument.activeElement;
  const fromOpen = item.contains(trigger) && trigger?.matches(OPEN);
  return () => {
    const remaining = rows(list);
    const current = remaining.find((row) => row.dataset['inboxItem'] === id);
    const next = current ?? remaining[Math.min(position, remaining.length - 1)];
    returnTo(
      list,
      (fromOpen ? current?.querySelector<HTMLElement>(OPEN) : undefined) ??
        next?.querySelector<HTMLElement>('button:not([disabled])')
    );
  };
}

/** The original control may have disappeared while the sheet was open. */
export function rememberInboxItem(id: string) {
  const item = rows(document).find(
    (row) =>
      row.dataset['inboxItem'] === id && !row.closest('[hidden], [inert]')
  );
  const list = item?.closest<HTMLElement>('[data-inbox-list]');
  if (!list || !item) return;
  const restore = rememberRow(list, item);
  return () => queueMicrotask(restore);
}

/** A directory can change scroll containers while the inbox itself stays mounted. */
export function watchInboxFocus(scope: string) {
  const list = document.querySelector<HTMLElement>(
    `[data-inbox-list="${scope}"]`
  );
  if (!list) return;
  const scroll = list.closest('[data-component="ScreenBodyScrollView"]');
  let restore: (() => void) | undefined;
  let focused: HTMLElement | undefined;
  const resize =
    typeof ResizeObserver === 'undefined'
      ? undefined
      : new ResizeObserver(() => {
          if (focused) reveal(focused);
        });
  const onFocus = () => {
    resize?.disconnect();
    const target = list.ownerDocument.activeElement;
    if (!(target instanceof HTMLElement) || !list.contains(target)) {
      focused = undefined;
      restore = undefined;
      return;
    }
    focused = target;
    const row = target.closest<HTMLElement>(ITEM);
    const fallback = row ? rememberRow(list, row) : () => returnTo(list, null);
    restore = () => {
      if (list.contains(target)) returnTo(list, target);
      else fallback();
    };
    if (scroll) resize?.observe(scroll);
    if (row) resize?.observe(row);
    resize?.observe(target);
  };
  list.ownerDocument.addEventListener('focusin', onFocus);
  onFocus();
  return () => {
    resize?.disconnect();
    list.ownerDocument.removeEventListener('focusin', onFocus);
    if (restore) queueMicrotask(restore);
  };
}
