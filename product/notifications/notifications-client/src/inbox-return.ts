import { createSteadyEffect } from '@platform/clock-client/steady';
import { commitNavigation } from '@platform/ui-semantic-client/semantic-navigation';
import { createUniqueId } from 'solid-js';

const LIST = '[data-kind="inbox-list"]';
const ITEM = '[data-kind="inbox-item"]';
const OPEN = '[data-action="open-message"]';

function rows(root: ParentNode) {
  return [...root.querySelectorAll<HTMLElement>(ITEM)];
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
}

function remember(
  list: HTMLElement,
  item: HTMLElement | null,
  trigger: Element | null = list.ownerDocument.activeElement
) {
  const id = item?.dataset['sourceid'];
  const position = item ? rows(list).indexOf(item) : 0;
  const fromOpen = item?.contains(trigger) && trigger?.matches(OPEN);
  return () => {
    if (
      trigger instanceof HTMLElement &&
      list.contains(trigger) &&
      (!item || item.contains(trigger))
    ) {
      if (!trigger.matches('[disabled]')) {
        returnTo(list, trigger);
        return;
      }
      if (!item) return;
    }
    const remaining = rows(list);
    const current = remaining.find((row) => row.dataset['sourceid'] === id);
    const next = current ?? remaining[Math.min(position, remaining.length - 1)];
    returnTo(
      list,
      (fromOpen ? current?.querySelector<HTMLElement>(OPEN) : undefined) ??
        next?.querySelector<HTMLElement>('button:not([disabled])')
    );
  };
}

export function rememberInboxItem(id: string, launcher?: 'title' | 'read') {
  const focused = document.activeElement?.closest<HTMLElement>(ITEM);
  const item =
    focused?.dataset['sourceid'] === id
      ? focused
      : rows(document).find(
          (row) =>
            row.dataset['sourceid'] === id && !row.closest('[hidden], [inert]')
        );
  const list = item?.closest<HTMLElement>(LIST);
  if (!list || !item) return;
  const trigger = launcher
    ? item.querySelector(launcher === 'read' ? OPEN : 'button')
    : list.ownerDocument.activeElement;
  const restore = remember(list, item, trigger);
  return () => {
    const active = list.ownerDocument.activeElement;
    if (list.closest('[inert]') || active?.closest('[role="dialog"]'))
      queueMicrotask(restore);
    else restore();
  };
}

export function useInboxReturn(current: () => unknown) {
  const id = createUniqueId();
  let restore: (() => void) | undefined;
  let previous: (() => void) | undefined;
  createSteadyEffect(current, () => restore?.());
  const watch = () => {
    const list = document.querySelector<HTMLElement>(
      `${LIST}[data-view-id="${id}"]`
    );
    if (!list) return;
    previous?.();
    previous = undefined;
    const track = () => {
      const active = list.ownerDocument.activeElement;
      restore =
        active && list.contains(active)
          ? remember(list, active.closest(ITEM))
          : undefined;
    };
    const leave = (event: FocusEvent) => {
      if (event.relatedTarget) restore = undefined;
    };
    track();
    list.addEventListener('focusin', track);
    list.addEventListener('focusout', leave);
    return () => {
      list.removeEventListener('focusin', track);
      list.removeEventListener('focusout', leave);
      previous = restore;
      restore = undefined;
    };
  };
  return { id, watch };
}
