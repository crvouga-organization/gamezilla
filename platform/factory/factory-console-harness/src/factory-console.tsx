import { ArrowsRotateRight, Key } from '@gravity-ui/icons';
import { Alert, Toast } from '@heroui/react';
import { consoleApi } from '@platform/factory-console-shared/console-api';
import type { ConsoleHost } from '@platform/factory-console-shared/console-ports';
import { factoryHealth } from '@platform/factory-console-shared/health';
import type { RunFilter } from '@platform/factory-console-shared/runs';
import type {
  Inspected,
  RefreshMs,
} from '@platform/factory-console-shared/view-state';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { BoardPage } from './board-page';
import { CommandPalette } from './command-palette';
import { DetailDrawer } from './detail-drawer';
import {
  ActivityDrawer,
  ConfirmDialog,
  PauseDialog,
  TokenDialog,
} from './dialogs';
import { ActionButton } from './layout-parts';
import { LoadingPage, OverviewPage } from './overview-page';
import { PullRequestsPage } from './pull-requests-page';
import { RunsPage } from './runs-page';
import { SettingsPage } from './settings-page';
import { Shell } from './shell';
import { useActions } from './use-actions';
import {
  type Console,
  ConsoleContext,
  type Surface,
  useConsole,
  useOverview,
  usePage,
} from './use-console';
import { WorkItemsPage } from './work-items-page';

export type FactoryConsoleProps = {
  readonly host: ConsoleHost;
  readonly apiBase?: string;
  readonly title?: string;
};

function Notices() {
  const { data, open } = useConsole();
  const errors = Object.entries(data.overview?.errors ?? {});
  return (
    <>
      {data.error && !data.overview && (
        <Alert status="danger">
          <Alert.Indicator />
          <Alert.Content className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 flex-col gap-1">
              <Alert.Title>The console cannot reach the factory</Alert.Title>
              <Alert.Description>{data.error}</Alert.Description>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <ActionButton
                icon={Key}
                label="Set token"
                onPress={() => open('token')}
              />
              <ActionButton
                icon={ArrowsRotateRight}
                label="Retry"
                tone="primary"
                onPress={data.refresh}
              />
            </div>
          </Alert.Content>
        </Alert>
      )}
      {data.overview?.stale && (
        <Alert status="warning">
          <Alert.Indicator />
          <Alert.Content className="flex min-w-0 flex-col gap-1">
            <Alert.Title>Some of this is out of date</Alert.Title>
            <Alert.Description>
              {errors
                .map(([part, message]) => `${part}: ${message}`)
                .join(' · ')}
            </Alert.Description>
          </Alert.Content>
        </Alert>
      )}
    </>
  );
}

function Page() {
  const { page, data } = useConsole();
  const overview = data.overview;
  if (page === 'settings') return <SettingsPage overview={overview} />;
  if (!overview) return <LoadingPage />;
  if (page === 'board') return <BoardPage overview={overview} />;
  if (page === 'pull-requests') return <PullRequestsPage overview={overview} />;
  if (page === 'work-items') return <WorkItemsPage overview={overview} />;
  if (page === 'runs') return <RunsPage overview={overview} />;
  return <OverviewPage overview={overview} />;
}

function useShortcut(toggle: () => void) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const modified = event.metaKey || event.ctrlKey;
      if (!modified || event.key.toLowerCase() !== 'k') return;
      event.preventDefault();
      toggle();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggle]);
}

function useSurfaces() {
  const [surface, setSurface] = useState<Surface | undefined>(undefined);
  const [inspected, inspect] = useState<Inspected | undefined>(undefined);
  const close = useCallback(() => setSurface(undefined), []);
  useShortcut(
    useCallback(
      () => setSurface((now) => (now === 'palette' ? undefined : 'palette')),
      []
    )
  );
  return { surface, open: setSurface, close, inspected, inspect };
}

function useConsoleState(props: FactoryConsoleProps) {
  const { host, apiBase = '/api', title = 'Software factory' } = props;
  const api = useMemo(
    () => consoleApi({ send: host.send, tokens: host.tokens, base: apiBase }),
    [host, apiBase]
  );
  const [refreshMs, setRefreshMs] = useState<RefreshMs>(15_000);
  const [runFilter, setRunFilter] = useState<RunFilter>('all');
  const { page, navigate } = usePage();
  const surfaces = useSurfaces();
  const data = useOverview(host, api, refreshMs);
  const openSurface = surfaces.open;
  const onUnauthorized = useCallback(() => openSurface('token'), [openSurface]);
  const actions = useActions({
    host,
    api,
    reload: data.reload,
    onUnauthorized,
  });
  useEffect(() => {
    if (data.unauthorized) openSurface('token');
  }, [data.unauthorized, openSurface]);
  const value: Console = {
    title,
    host,
    data,
    now: data.now,
    health: factoryHealth(data.overview),
    page,
    refreshMs,
    setRefreshMs,
    navigate,
    runFilter,
    showRuns: (filter) => {
      setRunFilter(filter);
      navigate('runs');
    },
    inspect: surfaces.inspect,
    open: openSurface,
    actions,
  };
  return { value, surfaces };
}

export function FactoryConsole(props: FactoryConsoleProps) {
  const { value, surfaces } = useConsoleState(props);
  const { surface, close } = surfaces;
  return (
    <ConsoleContext.Provider value={value}>
      <Toast.Provider placement="bottom end" />
      <Shell>
        <Notices />
        <Page />
      </Shell>
      <DetailDrawer item={surfaces.inspected} />
      <ConfirmDialog />
      <PauseDialog isOpen={surface === 'pause'} onClose={close} />
      <TokenDialog isOpen={surface === 'token'} onClose={close} />
      <ActivityDrawer isOpen={surface === 'activity'} onClose={close} />
      <CommandPalette isOpen={surface === 'palette'} onClose={close} />
    </ConsoleContext.Provider>
  );
}
