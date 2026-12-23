// @io-wall-ok timers
import { addons } from 'storybook/manager-api';
import { create } from 'storybook/theming';

const COLLAPSE_ADDON_ID = 'design-system/collapse-all-by-default';
const STORIES_COLLAPSE_ALL = 'storiesCollapseAll';
const TREE_SELECTOR = '#storybook-explorer-tree';
const EXPANDED_ROOT_SELECTOR =
  '#storybook-explorer-tree [data-action="collapse-root"][aria-expanded="true"]';
const EXPANDED_ANY_SELECTOR = '#storybook-explorer-tree [aria-expanded="true"]';
const SETTLE_WINDOW_MS = 400;
const BOOT_TIMEOUT_MS = 8000;

type CollapseApi = { readonly emit: (event: string) => void };

function collapseExpandedTree(api: CollapseApi): boolean {
  if (document.querySelector(EXPANDED_ANY_SELECTOR) === null) return false;
  api.emit(STORIES_COLLAPSE_ALL);
  const rootButtons = document.querySelectorAll(EXPANDED_ROOT_SELECTOR);
  for (const button of rootButtons) {
    if (button instanceof HTMLButtonElement) button.click();
  }
  return true;
}

function installInitialCollapse(api: CollapseApi): void {
  const listeners = new AbortController();
  let stopped = false;
  let settleTimer: number | undefined;
  const observerRef: { current: MutationObserver | undefined } = {
    current: undefined,
  };

  const stop = (): void => {
    if (stopped) return;
    stopped = true;
    if (settleTimer !== undefined) window.clearTimeout(settleTimer);
    observerRef.current?.disconnect();
    listeners.abort();
  };

  const runCollapse = (): void => {
    if (stopped || !collapseExpandedTree(api)) return;
    if (settleTimer !== undefined) window.clearTimeout(settleTimer);
    settleTimer = window.setTimeout(() => {
      if (!stopped) collapseExpandedTree(api);
      stop();
    }, SETTLE_WINDOW_MS);
  };

  const listenerOptions = { capture: true, signal: listeners.signal } as const;
  document.addEventListener(
    'pointerdown',
    (event) => {
      if (event.isTrusted) stop();
    },
    listenerOptions
  );
  document.addEventListener(
    'keydown',
    (event) => {
      if (event.isTrusted) stop();
    },
    listenerOptions
  );
  observerRef.current = new MutationObserver(() => {
    if (document.querySelector(TREE_SELECTOR) !== null) runCollapse();
  });
  observerRef.current.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['aria-expanded'],
  });
  window.setTimeout(stop, BOOT_TIMEOUT_MS);
  runCollapse();
}

addons.setConfig({
  theme: create({ base: 'dark', brandTitle: 'Design system' }),
  enableShortcuts: true,
  sidebar: {
    collapsedRoots: [
      'screens',
      'templates',
      'organisms',
      'molecules',
      'atoms',
      'foundations',
    ],
  },
});

addons.register(COLLAPSE_ADDON_ID, (api) => {
  if (typeof document !== 'undefined') installInitialCollapse(api);
});
