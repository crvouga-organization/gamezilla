import { toast } from '@heroui/react';
import { assert } from '@platform/assert-shared/singleton';
import {
  type ConsoleApi,
  errorText,
  Unauthorized,
} from '@platform/factory-console-shared/console-api';
import type { ConsoleHost } from '@platform/factory-console-shared/console-ports';
import type { FactoryHealth } from '@platform/factory-console-shared/health';
import type { Overview } from '@platform/factory-console-shared/overview';
import type { RunFilter } from '@platform/factory-console-shared/runs';
import {
  type Inspected,
  type PageId,
  pageOf,
  type RefreshMs,
} from '@platform/factory-console-shared/view-state';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import type { ConsoleActions } from './use-actions';

export type Surface = 'pause' | 'palette' | 'activity' | 'token';

type Loaded = {
  readonly overview: Overview | undefined;
  readonly now: number;
  readonly error: string | undefined;
  readonly unauthorized: string | undefined;
  readonly refreshing: boolean;
};

export type OverviewState = Loaded & {
  readonly hasToken: boolean;
  readonly reload: () => Promise<string | undefined>;
  readonly refresh: () => void;
  readonly saveToken: (token: string) => void;
  readonly clearToken: () => void;
};

export type Console = {
  readonly title: string;
  readonly host: ConsoleHost;
  readonly data: OverviewState;
  readonly now: number;
  readonly health: FactoryHealth;
  readonly page: PageId;
  readonly refreshMs: RefreshMs;
  readonly setRefreshMs: (next: RefreshMs) => void;
  readonly navigate: (page: PageId) => void;
  readonly runFilter: RunFilter;
  readonly showRuns: (filter: RunFilter) => void;
  readonly inspect: (item: Inspected | undefined) => void;
  readonly open: (surface: Surface) => void;
  readonly actions: ConsoleActions;
};

export const ConsoleContext = createContext<Console | undefined>(undefined);

export function useConsole(): Console {
  const value = useContext(ConsoleContext);
  assert.ok(value !== undefined, 'The console is used outside its provider.');
  return value;
}

function useLoad(host: ConsoleHost, api: ConsoleApi) {
  const [state, setState] = useState<Loaded>(() => ({
    overview: undefined,
    now: host.clock.now(),
    error: undefined,
    unauthorized: undefined,
    refreshing: false,
  }));
  const load = useCallback(async (): Promise<string | undefined> => {
    setState((before) => ({ ...before, refreshing: true }));
    try {
      const overview = await api.overview();
      setState({
        overview,
        now: host.clock.now(),
        error: undefined,
        unauthorized: undefined,
        refreshing: false,
      });
      return undefined;
    } catch (error) {
      const message = errorText(error);
      setState((before) => ({
        ...before,
        error: message,
        unauthorized: error instanceof Unauthorized ? message : undefined,
        refreshing: false,
      }));
      return message;
    }
  }, [api, host]);
  return { state, load };
}

function usePolling(
  host: ConsoleHost,
  load: () => Promise<unknown>,
  refreshMs: RefreshMs
) {
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (refreshMs === 0) return undefined;
    return host.timers.every(refreshMs, () => void load());
  }, [host, load, refreshMs]);
}

export function useOverview(
  host: ConsoleHost,
  api: ConsoleApi,
  refreshMs: RefreshMs
): OverviewState {
  const { state, load } = useLoad(host, api);
  const [hasToken, setHasToken] = useState(
    () => host.tokens.read() !== undefined
  );
  usePolling(host, load, refreshMs);
  const refresh = useCallback(() => {
    void load().then((failed) =>
      failed === undefined
        ? toast.info('Refreshed')
        : toast.danger('Refresh failed', { description: failed })
    );
  }, [load]);
  const saveToken = useCallback(
    (token: string) => {
      host.tokens.write(token);
      setHasToken(true);
      void load();
    },
    [host, load]
  );
  const clearToken = useCallback(() => {
    host.tokens.clear();
    setHasToken(false);
    toast.info('Token removed');
    void load();
  }, [host, load]);
  return { ...state, hasToken, reload: load, refresh, saveToken, clearToken };
}

export function usePage() {
  const [page, setPage] = useState<PageId>(() => pageOf(window.location.hash));
  const navigate = useCallback((next: PageId) => {
    setPage(next);
    window.history.replaceState(null, '', `#${next}`);
  }, []);
  useEffect(() => {
    const onChange = () => setPage(pageOf(window.location.hash));
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return { page, navigate };
}
