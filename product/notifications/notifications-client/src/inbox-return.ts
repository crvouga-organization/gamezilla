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

function remember(list: HTMLElement, item: HTMLElement | null) {
  const id = item?.dataset['sourceid'];
  const position = item ? rows(list).indexOf(item) : 0;
  const trigger = list.ownerDocument.activeElement;
  const fromOpen = item?.contains(trigger) && trigger?.matches(OPEN);
  return () =>
    queueMicrotask(() => {
      if (
        trigger instanceof HTMLElement &&
        list.contains(trigger) &&
        (!item || item.contains(trigger)) &&
        !trigger.matches(':disabled')
      ) {
        returnTo(list, trigger);
        return;
      }
      const remaining = rows(list);
      const current = remaining.find((row) => row.dataset['sourceid'] === id);
      const next =
        current ?? remaining[Math.min(position, remaining.length - 1)];
      returnTo(
        list,
        (fromOpen ? current?.querySelector<HTMLElement>(OPEN) : undefined) ??
          next?.querySelector<HTMLElement>('button:not([disabled])')
      );
    });
}

export function rememberInboxItem(id: string) {
  const item = rows(document).find(
    (row) => row.dataset['sourceid'] === id && !row.closest('[hidden], [inert]')
  );
  const list = item?.closest<HTMLElement>(LIST);
  return list && item ? remember(list, item) : undefined;
}

export function useInboxReturn(current: () => unknown) {
  const id = createUniqueId();
  let restore: (() => void) | undefined;
  createSteadyEffect(current, () => restore?.());
  const watch = () => {
    const list = document.querySelector<HTMLElement>(
      `${LIST}[data-view-id="${id}"]`
    );
    if (!list) return;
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
      restore?.();
      restore = undefined;
    };
  };
  return { id, watch };
}
