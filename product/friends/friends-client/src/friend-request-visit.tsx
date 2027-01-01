import { useScreenActive } from '@platform/clock-client/display-refresh';
import { createSteadyEffect, createSteadySignal } from '@platform/clock-client/steady';
import { commitNavigation } from '@platform/ui-semantic-client/semantic-navigation';
import type { JSX } from '@solidjs/web';
import {
  createContext,
  createSignal,
  createUniqueId,
  useContext,
} from 'solid-js';

export const REQUESTS_SHOWN = 4;

function usePages() {
  const active = useScreenActive();
  return {
    id: createUniqueId(),
    incoming: createSteadySignal(active, () => REQUESTS_SHOWN),
    outgoing: createSteadySignal(active, () => REQUESTS_SHOWN),
  };
}

const Visit = createContext<ReturnType<typeof usePages>>();

/** A layout change replaces both request lists within the same Friends visit. */
export function FriendRequestVisit(props: { readonly children: JSX.Element }): JSX.Element {
  const pages = usePages();
  return <Visit value={pages}>{props.children}</Visit>;
}

export function useRequestLimit(outgoing: boolean) {
  const pages = useContext(Visit);
  return (
    pages?.[outgoing ? 'outgoing' : 'incoming'] ?? createSignal(REQUESTS_SHOWN)
  );
}

const REQUEST = '[data-kind="friend-request"]';

function focusedRequest(id: string) {
  if (typeof document === 'undefined') return;
  const focused = document.activeElement;
  const row = focused?.closest(REQUEST);
  const panel = `[data-panel-id="friend-requests"][data-view-id="${id}"]`;
  if (!focused || !row?.closest(panel)) return;
  const href = row.querySelector('a')?.href;
  if (!href) return;
  const button = [...row.querySelectorAll('button')].findIndex(
    (action) => action === focused
  );
  return () => {
    const list = document.querySelector<HTMLElement>(panel);
    if (!list) return;
    const link = [...list.querySelectorAll('a')].find(
      (person) => person.href === href
    );
    if (!link) return;
    const action = link.closest(REQUEST)?.querySelectorAll('button')[button];
    commitNavigation('within-page', () => undefined, {
      replacement: list,
      restoreTo: action ?? link,
    });
  };
}

/** Read the departing panel before the directory replaces it. */
export function useRequestPanel() {
  const visit = useContext(Visit);
  const dataSet = {
    'panel-id': 'friend-requests',
    ...(visit && { 'view-id': visit.id }),
  };
  const resume = visit && focusedRequest(visit.id);
  // Restore before the sheet chooses its initial focus.
  if (resume) createSteadyEffect(() => resume, (restore) => restore());
  return { dataSet, resume: !!resume };
}
