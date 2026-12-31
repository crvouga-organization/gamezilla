import { Button, Chip, Kbd, Separator, Tooltip } from '@heroui/react';
import { Sidebar } from '@heroui-pro/react/sidebar';
import {
  Activity,
  ArrowUpRight,
  Columns3,
  Factory,
  GitPullRequest,
  History,
  Inbox,
  LayoutDashboard,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
} from 'lucide-react';
import type { ReactNode } from 'react';
import type { Overview } from '../api';
import {
  bucketRuns,
  type FactoryHealth,
  formatRelativeTime,
  formatUtcTimestamp,
  isArmed,
} from '../board';
import type { PageId } from '../types';
import { FactoryStateChip } from './status-badges';

const PAGE_TITLES: Record<PageId, string> = {
  overview: 'Overview',
  pipeline: 'Pipeline',
  'merge-lane': 'Merge Lane',
  issues: 'Issues',
  runs: 'Workflow Runs',
  settings: 'Settings',
};

const HEALTH_DOT_CLASSES: Record<FactoryHealth, string> = {
  paused: 'bg-danger',
  disabled: 'bg-warning',
  active: 'bg-accent animate-pulse',
  operational: 'bg-success',
  loading: 'bg-muted',
};

type ShellProps = {
  readonly page: PageId;
  readonly onNavigate: (page: PageId) => void;
  readonly data: Overview | undefined;
  readonly health: FactoryHealth;
  readonly busy: boolean;
  readonly refreshing: boolean;
  readonly sessionCount: number;
  readonly onRefresh: () => void;
  readonly onDispatch: () => void;
  readonly onPause: () => void;
  readonly onResume: () => void;
  readonly onOpenCommand: () => void;
  readonly onOpenSessionLog: () => void;
  readonly children: ReactNode;
};

type SidebarCounts = {
  readonly pipelineTotal: number;
  readonly failedRuns: number;
  readonly runningRuns: number;
  readonly armedPulls: number;
  readonly totalPulls: number;
  readonly totalIssues: number;
};

function computeSidebarCounts(data: Overview | undefined): SidebarCounts {
  const buckets = bucketRuns(data?.runs);
  const queueCount = data?.queue?.length ?? 0;
  const triageCount = data?.triage?.length ?? 0;
  const totalPulls = data?.pulls?.length ?? 0;
  const armedPulls = (data?.pulls ?? []).filter(isArmed).length;
  return {
    pipelineTotal: queueCount + triageCount + totalPulls,
    failedRuns: buckets.failed.length,
    runningRuns: buckets.running.length,
    armedPulls,
    totalPulls,
    totalIssues: queueCount + triageCount,
  };
}

function RunsNavChip({ counts }: { readonly counts: SidebarCounts }) {
  if (counts.failedRuns > 0) {
    return (
      <Sidebar.MenuChip>
        <Chip size="sm" variant="soft" color="danger" className="tabular-nums">
          {counts.failedRuns}
        </Chip>
      </Sidebar.MenuChip>
    );
  }
  if (counts.runningRuns > 0) {
    return (
      <Sidebar.MenuChip>
        <Chip size="sm" variant="soft" color="accent" className="tabular-nums">
          {counts.runningRuns}
        </Chip>
      </Sidebar.MenuChip>
    );
  }
  return null;
}

function ObserveMenuGroup({
  page,
  hasData,
  counts,
  onNavigate,
}: {
  readonly page: PageId;
  readonly hasData: boolean;
  readonly counts: SidebarCounts;
  readonly onNavigate: (page: PageId) => void;
}) {
  return (
    <Sidebar.Group>
      <Sidebar.GroupLabel>Observe</Sidebar.GroupLabel>
      <Sidebar.Menu aria-label="Observe navigation">
        <Sidebar.MenuItem
          id="overview"
          textValue="Overview"
          isCurrent={page === 'overview'}
          onAction={() => onNavigate('overview')}
        >
          <Sidebar.MenuIcon>
            <LayoutDashboard size={16} />
          </Sidebar.MenuIcon>
          <Sidebar.MenuLabel>Overview</Sidebar.MenuLabel>
        </Sidebar.MenuItem>

        <Sidebar.MenuItem
          id="pipeline"
          textValue="Pipeline"
          isCurrent={page === 'pipeline'}
          onAction={() => onNavigate('pipeline')}
        >
          <Sidebar.MenuIcon>
            <Columns3 size={16} />
          </Sidebar.MenuIcon>
          <Sidebar.MenuLabel>Pipeline</Sidebar.MenuLabel>
          {hasData && (
            <Sidebar.MenuChip>
              <Chip
                size="sm"
                variant="soft"
                color="default"
                className="tabular-nums"
              >
                {counts.pipelineTotal}
              </Chip>
            </Sidebar.MenuChip>
          )}
        </Sidebar.MenuItem>

        <Sidebar.MenuItem
          id="runs"
          textValue="Workflow Runs"
          isCurrent={page === 'runs'}
          onAction={() => onNavigate('runs')}
        >
          <Sidebar.MenuIcon>
            <Activity size={16} />
          </Sidebar.MenuIcon>
          <Sidebar.MenuLabel>Workflow Runs</Sidebar.MenuLabel>
          <RunsNavChip counts={counts} />
        </Sidebar.MenuItem>
      </Sidebar.Menu>
    </Sidebar.Group>
  );
}

function OperateMenuGroup({
  page,
  hasData,
  counts,
  onNavigate,
}: {
  readonly page: PageId;
  readonly hasData: boolean;
  readonly counts: SidebarCounts;
  readonly onNavigate: (page: PageId) => void;
}) {
  return (
    <Sidebar.Group>
      <Sidebar.GroupLabel>Operate</Sidebar.GroupLabel>
      <Sidebar.Menu aria-label="Operate navigation">
        <Sidebar.MenuItem
          id="merge-lane"
          textValue="Merge Lane"
          isCurrent={page === 'merge-lane'}
          onAction={() => onNavigate('merge-lane')}
        >
          <Sidebar.MenuIcon>
            <GitPullRequest size={16} />
          </Sidebar.MenuIcon>
          <Sidebar.MenuLabel>Merge Lane</Sidebar.MenuLabel>
          {hasData && (
            <Sidebar.MenuChip>
              <Chip
                size="sm"
                variant="soft"
                color={counts.armedPulls > 0 ? 'success' : 'default'}
                className="tabular-nums"
              >
                {counts.armedPulls}/{counts.totalPulls}
              </Chip>
            </Sidebar.MenuChip>
          )}
        </Sidebar.MenuItem>

        <Sidebar.MenuItem
          id="issues"
          textValue="Issues"
          isCurrent={page === 'issues'}
          onAction={() => onNavigate('issues')}
        >
          <Sidebar.MenuIcon>
            <Inbox size={16} />
          </Sidebar.MenuIcon>
          <Sidebar.MenuLabel>Issues</Sidebar.MenuLabel>
          {hasData && (
            <Sidebar.MenuChip>
              <Chip
                size="sm"
                variant="soft"
                color="default"
                className="tabular-nums"
              >
                {counts.totalIssues}
              </Chip>
            </Sidebar.MenuChip>
          )}
        </Sidebar.MenuItem>
      </Sidebar.Menu>
    </Sidebar.Group>
  );
}

function SidebarNavigation({
  page,
  onNavigate,
  data,
  health,
}: {
  readonly page: PageId;
  readonly onNavigate: (page: PageId) => void;
  readonly data: Overview | undefined;
  readonly health: FactoryHealth;
}) {
  const counts = computeSidebarCounts(data);
  const repoShort = data?.repo?.split('/').at(-1) ?? 'factory';
  const repoUrl = data?.links?.['home'];

  return (
    <>
      <Sidebar.Header className="px-3 py-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent/15 text-accent border border-accent/25">
            <Factory size={16} />
          </div>
          <div data-sidebar="label" className="min-w-0 flex-1">
            <div className="truncate text-sm font-semibold tracking-tight text-foreground">
              Software Factory
            </div>
            <div className="truncate text-xs text-muted font-mono">
              {repoShort}
            </div>
          </div>
        </div>
      </Sidebar.Header>

      <Sidebar.Content>
        <ObserveMenuGroup
          page={page}
          hasData={data !== undefined}
          counts={counts}
          onNavigate={onNavigate}
        />
        <Sidebar.Separator />
        <OperateMenuGroup
          page={page}
          hasData={data !== undefined}
          counts={counts}
          onNavigate={onNavigate}
        />
        <Sidebar.Separator />
        <Sidebar.Group>
          <Sidebar.GroupLabel>System</Sidebar.GroupLabel>
          <Sidebar.Menu aria-label="System navigation">
            <Sidebar.MenuItem
              id="settings"
              textValue="Settings"
              isCurrent={page === 'settings'}
              onAction={() => onNavigate('settings')}
            >
              <Sidebar.MenuIcon>
                <Settings size={16} />
              </Sidebar.MenuIcon>
              <Sidebar.MenuLabel>Settings</Sidebar.MenuLabel>
            </Sidebar.MenuItem>
          </Sidebar.Menu>
        </Sidebar.Group>
      </Sidebar.Content>

      <Sidebar.Footer className="border-t border-separator p-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            aria-hidden="true"
            className={`size-2.5 shrink-0 rounded-full ${HEALTH_DOT_CLASSES[health]}`}
          />
          <div data-sidebar="label" className="min-w-0 flex-1 space-y-1">
            <FactoryStateChip health={health} />
            {repoUrl && (
              <a
                href={repoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1 text-xs text-muted hover:text-foreground transition-colors truncate"
              >
                <span className="truncate">{data?.repo}</span>
                <ArrowUpRight size={11} className="shrink-0" />
              </a>
            )}
          </div>
        </div>
      </Sidebar.Footer>
    </>
  );
}

function ConsoleTopBar({
  page,
  data,
  health,
  busy,
  refreshing,
  sessionCount,
  onRefresh,
  onDispatch,
  onPause,
  onResume,
  onOpenCommand,
  onOpenSessionLog,
}: Omit<ShellProps, 'onNavigate' | 'children'>) {
  const paused = Boolean(data?.status?.paused);
  return (
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-separator bg-background/85 px-4 backdrop-blur-md sm:px-6">
      <div className="flex min-w-0 items-center gap-2.5">
        <Sidebar.Trigger aria-label="Toggle navigation sidebar" />
        <Separator orientation="vertical" className="h-4" />
        <h1 className="truncate text-sm font-semibold tracking-tight text-foreground sm:text-base">
          {PAGE_TITLES[page]}
        </h1>
        <div className="hidden sm:flex">
          <FactoryStateChip health={health} />
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <Button
          size="sm"
          variant="secondary"
          onPress={onOpenCommand}
          className="hidden md:inline-flex gap-2 text-muted"
          aria-label="Open command palette"
        >
          <Search size={14} />
          <span className="text-xs">Search</span>
          <Kbd>
            <Kbd.Abbr keyValue="command" />
            <Kbd.Content>K</Kbd.Content>
          </Kbd>
        </Button>

        <Tooltip delay={400}>
          <Tooltip.Trigger>
            <Button
              isIconOnly
              size="sm"
              variant="ghost"
              onPress={onOpenCommand}
              className="md:hidden"
              aria-label="Search commands"
            >
              <Search size={15} />
            </Button>
          </Tooltip.Trigger>
          <Tooltip.Content>Command palette (⌘K)</Tooltip.Content>
        </Tooltip>

        <Tooltip delay={400}>
          <Tooltip.Trigger>
            <Button
              isIconOnly
              size="sm"
              variant="ghost"
              onPress={onOpenSessionLog}
              aria-label="Session action history"
              className="relative"
            >
              <History size={15} />
              {sessionCount > 0 && (
                <span className="absolute right-1 top-1 size-1.5 rounded-full bg-accent" />
              )}
            </Button>
          </Tooltip.Trigger>
          <Tooltip.Content>
            Session history ({sessionCount} action
            {sessionCount === 1 ? '' : 's'})
          </Tooltip.Content>
        </Tooltip>

        <Tooltip delay={400}>
          <Tooltip.Trigger>
            <Button
              isIconOnly
              size="sm"
              variant="ghost"
              isDisabled={refreshing}
              onPress={onRefresh}
              aria-label="Refresh factory data"
            >
              <RefreshCw
                size={15}
                className={refreshing ? 'animate-spin' : ''}
              />
            </Button>
          </Tooltip.Trigger>
          <Tooltip.Content>
            {data
              ? `Updated ${formatRelativeTime(data.fetchedAt)} (${formatUtcTimestamp(data.fetchedAt)})`
              : 'Refresh now'}
          </Tooltip.Content>
        </Tooltip>

        <Separator orientation="vertical" className="hidden h-4 sm:block" />

        {paused ? (
          <Button
            size="sm"
            variant="primary"
            isDisabled={busy}
            onPress={onResume}
          >
            <RotateCcw size={14} />
            <span className="hidden sm:inline">Resume</span>
          </Button>
        ) : (
          <Button
            size="sm"
            variant="danger-soft"
            isDisabled={busy || !data}
            onPress={onPause}
          >
            <Pause size={14} />
            <span className="hidden sm:inline">Pause</span>
          </Button>
        )}

        <Button
          size="sm"
          variant="primary"
          isDisabled={busy || !data}
          onPress={onDispatch}
        >
          <Play size={14} />
          <span className="hidden sm:inline">Run sweep</span>
        </Button>
      </div>
    </header>
  );
}

export function ConsoleShell(props: ShellProps) {
  const { page, onNavigate, data, health, children } = props;
  return (
    <Sidebar.Provider variant="inset" collapsible="icon" toggleShortcut="mod+b">
      <Sidebar>
        <SidebarNavigation
          page={page}
          onNavigate={onNavigate}
          data={data}
          health={health}
        />
        <Sidebar.Rail />
      </Sidebar>

      <Sidebar.Mobile>
        <SidebarNavigation
          page={page}
          onNavigate={onNavigate}
          data={data}
          health={health}
        />
      </Sidebar.Mobile>

      <Sidebar.Main className="flex min-w-0 flex-1 flex-col bg-background">
        <ConsoleTopBar {...props} />
        <div className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {children}
        </div>
      </Sidebar.Main>
    </Sidebar.Provider>
  );
}
