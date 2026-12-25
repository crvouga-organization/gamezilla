import { commitNavigation } from '@platform/ui-semantic-client/semantic-navigation';
import { createSignal, onCleanup } from 'solid-js';
import type { ConsoleNavPatch, ConsoleNavState } from './console-nav';
import {
  applyConsoleNavPatch,
  buildConsoleSearch,
  consoleNavEqual,
  parseConsoleNav,
} from './console-nav';
import type { ConsoleNavHistoryMode } from './console-nav-real';
import {
  readConsoleNavSearch,
  subscribeConsoleNavPopState,
  writeConsoleNavUrl,
} from './console-nav-real';

type UseConsoleNavResult = {
  readonly state: ConsoleNavState;
  readonly patch: (
    partial: ConsoleNavPatch,
    mode?: ConsoleNavHistoryMode
  ) => void;
};

export function useConsoleNav(): UseConsoleNavResult {
  let current = parseConsoleNav(readConsoleNavSearch());
  const [state, setState] = createSignal(current);
  const commit = (next: ConsoleNavState): void => {
    current = next;
    setState(next);
  };
  writeConsoleNavUrl(
    buildConsoleSearch(current, readConsoleNavSearch()),
    current,
    'replace'
  );
  onCleanup(
    subscribeConsoleNavPopState(() => {
      commit(parseConsoleNav(readConsoleNavSearch()));
    })
  );
  return {
    get state() {
      return state();
    },
    patch(partial, mode = 'push') {
      const next = applyConsoleNavPatch(current, partial);
      if (consoleNavEqual(current, next)) return;
      commitNavigation(
        partial.pane === undefined ? 'within-page' : 'destination',
        () => {
          writeConsoleNavUrl(
            buildConsoleSearch(next, readConsoleNavSearch()),
            next,
            mode
          );
          commit(next);
        }
      );
    },
  };
}
