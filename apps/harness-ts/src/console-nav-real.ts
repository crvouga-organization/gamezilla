import type { ConsoleNavState } from './console-nav';

export type ConsoleNavHistoryMode = 'push' | 'replace';

export function readConsoleNavSearch(): string {
  return window.location.search;
}

export function writeConsoleNavUrl(
  search: string,
  state: ConsoleNavState,
  mode: ConsoleNavHistoryMode
): void {
  const url = `${window.location.pathname}${search}${window.location.hash}`;
  const existing: unknown = window.history.state;
  const historyState =
    typeof existing === 'object' && existing !== null
      ? { ...existing, consoleNav: state }
      : { consoleNav: state };
  if (mode === 'replace') window.history.replaceState(historyState, '', url);
  else window.history.pushState(historyState, '', url);
}

export function subscribeConsoleNavPopState(onPop: () => void): () => void {
  window.addEventListener('popstate', onPop);
  return () => window.removeEventListener('popstate', onPop);
}
