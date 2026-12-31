import { Alert, Button, Toast } from '@heroui/react';
import { KeyRound, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { Issue, Overview, Pull } from './api';
import {
  type FactoryHealth,
  factoryHealthState,
  isArmed,
  type RunStatusFilter,
} from './board';
import { CommandPalette } from './components/command-palette';
import { DetailDrawer } from './components/detail-drawer';
import {
  ConfirmActionDialog,
  ConsoleAuthModal,
  PauseFactoryModal,
  SessionLogDrawer,
} from './components/dialogs';
import { ConsoleShell } from './components/shell';
import type {
  ConfirmRequest,
  InspectableItem,
  PageId,
  RefreshIntervalMs,
} from './types';
import {
  useFactoryActions,
  useFactoryData,
  useHashNavigation,
} from './use-factory-console';
import { IssuesView } from './views/issues-view';
import { MergeLaneView } from './views/merge-lane-view';
import { OverviewLoading, OverviewView } from './views/overview-view';
import { PipelineView } from './views/pipeline-view';
import { RunsView } from './views/runs-view';
import { SettingsView } from './views/settings-view';

function ActiveSurface({
  page,
  data,
  health,
  busy,
  refreshMs,
  runsStatusFilter,
  onNavigate,
  onOpenRunsFiltered,
  onRunsStatusFilterChange,
  onInspect,
  onToggleArm,
  onPromoteIssue,
  onRemoveIssue,
  onResume,
  onRefreshMsChange,
  onToggleEnabled,
  onOpenAuthModal,
  onClearToken,
}: {
  readonly page: PageId;
  readonly data: Overview | undefined;
  readonly health: FactoryHealth;
  readonly busy: boolean;
  readonly refreshMs: RefreshIntervalMs;
  readonly runsStatusFilter: RunStatusFilter;
  readonly onNavigate: (page: PageId) => void;
  readonly onOpenRunsFiltered: (filter: 'failed' | 'all') => void;
  readonly onRunsStatusFilterChange: (next: RunStatusFilter) => void;
  readonly onInspect: (item: InspectableItem) => void;
  readonly onToggleArm: (pull: Pull) => void;
  readonly onPromoteIssue: (issue: Issue) => void;
  readonly onRemoveIssue: (issue: Issue) => void;
  readonly onResume: () => void;
  readonly onRefreshMsChange: (next: RefreshIntervalMs) => void;
  readonly onToggleEnabled: (next: boolean) => void;
  readonly onOpenAuthModal: () => void;
  readonly onClearToken: () => void;
}) {
  if (page === 'settings') {
    return (
      <SettingsView
        data={data}
        busy={busy}
        refreshMs={refreshMs}
        onRefreshMsChange={onRefreshMsChange}
        onToggleEnabled={onToggleEnabled}
        onOpenAuthModal={onOpenAuthModal}
        onClearToken={onClearToken}
      />
    );
  }
  if (!data) return <OverviewLoading />;
  if (page === 'pipeline') {
    return (
      <PipelineView
        data={data}
        busy={busy}
        onInspect={onInspect}
        onPromoteIssue={onPromoteIssue}
        onRemoveIssue={onRemoveIssue}
        onToggleArm={onToggleArm}
      />
    );
  }
  if (page === 'merge-lane') {
    return (
      <MergeLaneView
        data={data}
        busy={busy}
        onInspect={onInspect}
        onToggleArm={onToggleArm}
      />
    );
  }
  if (page === 'issues') {
    return (
      <IssuesView
        data={data}
        busy={busy}
        onInspect={onInspect}
        onPromoteIssue={onPromoteIssue}
        onRemoveIssue={onRemoveIssue}
      />
    );
  }
  if (page === 'runs') {
    return (
      <RunsView
        data={data}
        statusFilter={runsStatusFilter}
        onStatusFilterChange={onRunsStatusFilterChange}
        onInspect={onInspect}
      />
    );
  }
  return (
    <OverviewView
      data={data}
      health={health}
      busy={busy}
      onNavigate={onNavigate}
      onOpenRunsFiltered={onOpenRunsFiltered}
      onInspect={onInspect}
      onToggleArm={onToggleArm}
      onResume={onResume}
    />
  );
}

function StatusBanners({
  loadError,
  data,
  onOpenAuth,
  onRetry,
}: {
  readonly loadError: string | null;
  readonly data: Overview | undefined;
  readonly onOpenAuth: () => void;
  readonly onRetry: () => void;
}) {
  return (
    <>
      {loadError && !data && (
        <Alert status="danger">
          <Alert.Indicator />
          <Alert.Content className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <Alert.Title>Unable to reach factory API</Alert.Title>
              <Alert.Description>{loadError}</Alert.Description>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Button size="sm" variant="secondary" onPress={onOpenAuth}>
                <KeyRound size={14} />
                Set token
              </Button>
              <Button size="sm" variant="primary" onPress={onRetry}>
                <RefreshCw size={14} />
                Retry
              </Button>
            </div>
          </Alert.Content>
        </Alert>
      )}

      {data?.stale && (
        <Alert status="warning">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Title>
              Showing cached data (GitHub refresh partial)
            </Alert.Title>
            <Alert.Description>
              {Object.entries(data.errors)
                .map(([key, msg]) => `${key}: ${msg}`)
                .join(' · ')}
            </Alert.Description>
          </Alert.Content>
        </Alert>
      )}
    </>
  );
}

function useCommandShortcut(onToggle: () => void) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        onToggle();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onToggle]);
}

function ConsoleOverlays({
  factory,
  actions,
  inspecting,
  confirmRequest,
  pauseOpen,
  commandOpen,
  sessionOpen,
  onCloseInspect,
  onCloseConfirm,
  onClosePause,
  onCloseCommand,
  onCloseSession,
  onNavigate,
  onInspect,
  onOpenPause,
}: {
  readonly factory: ReturnType<typeof useFactoryData>;
  readonly actions: ReturnType<typeof useFactoryActions>;
  readonly inspecting: InspectableItem | null;
  readonly confirmRequest: ConfirmRequest | null;
  readonly pauseOpen: boolean;
  readonly commandOpen: boolean;
  readonly sessionOpen: boolean;
  readonly onCloseInspect: () => void;
  readonly onCloseConfirm: () => void;
  readonly onClosePause: () => void;
  readonly onCloseCommand: () => void;
  readonly onCloseSession: () => void;
  readonly onNavigate: (page: PageId) => void;
  readonly onInspect: (item: InspectableItem) => void;
  readonly onOpenPause: () => void;
}) {
  const armedCount = (factory.data?.pulls ?? []).filter(isArmed).length;
  return (
    <>
      <DetailDrawer
        item={inspecting}
        busy={actions.busy}
        onClose={onCloseInspect}
        onToggleArm={actions.toggleArm}
        onPromoteIssue={actions.promoteIssue}
        onRemoveIssue={actions.removeIssue}
      />
      <ConfirmActionDialog
        request={confirmRequest}
        busy={actions.busy}
        onClose={onCloseConfirm}
      />
      <PauseFactoryModal
        isOpen={pauseOpen}
        armedCount={armedCount}
        busy={actions.busy}
        onClose={onClosePause}
        onConfirm={(reason, disarm) => {
          onClosePause();
          actions.pauseFactory(reason, disarm);
        }}
      />
      <ConsoleAuthModal
        isOpen={factory.authOpen}
        errorMessage={factory.authError}
        onClose={() => factory.setAuthOpen(false)}
        onSubmit={factory.submitToken}
      />
      <SessionLogDrawer
        isOpen={sessionOpen}
        entries={actions.sessionLog}
        onClose={onCloseSession}
        onClear={actions.clearSessionLog}
      />
      <CommandPalette
        isOpen={commandOpen}
        data={factory.data}
        onClose={onCloseCommand}
        onNavigate={onNavigate}
        onInspect={onInspect}
        onDispatch={actions.requestDispatch}
        onPause={onOpenPause}
        onResume={actions.requestResume}
        onRefresh={() => void factory.refresh(true)}
      />
    </>
  );
}

function useConsoleState() {
  const { page, navigate } = useHashNavigation();
  const [refreshMs, setRefreshMs] = useState<RefreshIntervalMs>(15_000);
  const [runsStatusFilter, setRunsStatusFilter] =
    useState<RunStatusFilter>('all');
  const [inspecting, setInspecting] = useState<InspectableItem | null>(null);
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(
    null
  );
  const [pauseOpen, setPauseOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [sessionOpen, setSessionOpen] = useState(false);

  const factory = useFactoryData(refreshMs);
  const onAuthError = useCallback(
    (message: string) => {
      factory.setAuthError(message);
      factory.setAuthOpen(true);
    },
    [factory.setAuthError, factory.setAuthOpen]
  );
  const actions = useFactoryActions({
    refresh: factory.refresh,
    onAuthError,
    onConfirmRequest: setConfirmRequest,
  });

  useCommandShortcut(useCallback(() => setCommandOpen((open) => !open), []));

  const openRunsFiltered = useCallback(
    (filter: 'failed' | 'all') => {
      setRunsStatusFilter(filter);
      navigate('runs');
    },
    [navigate]
  );

  return {
    page,
    navigate,
    refreshMs,
    setRefreshMs,
    runsStatusFilter,
    setRunsStatusFilter,
    inspecting,
    setInspecting,
    confirmRequest,
    setConfirmRequest,
    pauseOpen,
    setPauseOpen,
    commandOpen,
    setCommandOpen,
    sessionOpen,
    setSessionOpen,
    factory,
    actions,
    openRunsFiltered,
  };
}

export function App() {
  const s = useConsoleState();
  const health = factoryHealthState(s.factory.data);

  return (
    <>
      <Toast.Provider placement="bottom end" />
      <ConsoleShell
        page={s.page}
        onNavigate={s.navigate}
        data={s.factory.data}
        health={health}
        busy={s.actions.busy}
        refreshing={s.factory.refreshing}
        sessionCount={s.actions.sessionLog.length}
        onRefresh={() => void s.factory.refresh(true)}
        onDispatch={s.actions.requestDispatch}
        onPause={() => s.setPauseOpen(true)}
        onResume={s.actions.requestResume}
        onOpenCommand={() => s.setCommandOpen(true)}
        onOpenSessionLog={() => s.setSessionOpen(true)}
      >
        <div className="space-y-5">
          <StatusBanners
            loadError={s.factory.loadError}
            data={s.factory.data}
            onOpenAuth={() => s.factory.setAuthOpen(true)}
            onRetry={() => void s.factory.refresh(true)}
          />
          <ActiveSurface
            page={s.page}
            data={s.factory.data}
            health={health}
            busy={s.actions.busy}
            refreshMs={s.refreshMs}
            runsStatusFilter={s.runsStatusFilter}
            onNavigate={s.navigate}
            onOpenRunsFiltered={s.openRunsFiltered}
            onRunsStatusFilterChange={s.setRunsStatusFilter}
            onInspect={s.setInspecting}
            onToggleArm={s.actions.toggleArm}
            onPromoteIssue={s.actions.promoteIssue}
            onRemoveIssue={s.actions.removeIssue}
            onResume={s.actions.requestResume}
            onRefreshMsChange={s.setRefreshMs}
            onToggleEnabled={s.actions.toggleEnabled}
            onOpenAuthModal={() => s.factory.setAuthOpen(true)}
            onClearToken={s.factory.clearToken}
          />
        </div>
      </ConsoleShell>
      <ConsoleOverlays
        factory={s.factory}
        actions={s.actions}
        inspecting={s.inspecting}
        confirmRequest={s.confirmRequest}
        pauseOpen={s.pauseOpen}
        commandOpen={s.commandOpen}
        sessionOpen={s.sessionOpen}
        onCloseInspect={() => s.setInspecting(null)}
        onCloseConfirm={() => s.setConfirmRequest(null)}
        onClosePause={() => s.setPauseOpen(false)}
        onCloseCommand={() => s.setCommandOpen(false)}
        onCloseSession={() => s.setSessionOpen(false)}
        onNavigate={s.navigate}
        onInspect={s.setInspecting}
        onOpenPause={() => s.setPauseOpen(true)}
      />
    </>
  );
}
