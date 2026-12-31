import { Alert, Button, Card, ProgressBar, Skeleton } from '@heroui/react';
import { EmptyState } from '@heroui-pro/react/empty-state';
import { Timeline } from '@heroui-pro/react/timeline';
import { Widget } from '@heroui-pro/react/widget';
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  CircleCheck,
  CirclePause,
  CircleX,
  Clock,
  GitBranch,
  GitPullRequest,
  Inbox,
  Lock,
  LockOpen,
  RotateCcw,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import type { ReactNode } from 'react';
import type { Overview, PauseIssueSummary, Pull, Run } from '../api';
import {
  bucketRuns,
  classifyRun,
  type FactoryHealth,
  formatDuration,
  formatRelativeTime,
  formatUtcTimestamp,
  isArmed,
  isRunActive,
  parseRunTitle,
  sortedQueue,
  sweepMetrics,
} from '../board';
import {
  AutoMergeChip,
  PullOriginChip,
  RunStatusChip,
} from '../components/status-badges';
import type { InspectableItem, PageId } from '../types';

const ICON_TONE_CLASSES: Record<
  'default' | 'accent' | 'success' | 'warning' | 'danger',
  string
> = {
  danger: 'bg-danger/12 text-danger',
  success: 'bg-success/12 text-success',
  warning: 'bg-warning/12 text-warning',
  accent: 'bg-accent/12 text-accent',
  default: 'bg-default text-muted',
};

const HEARTBEAT_ICON_CLASSES: Record<FactoryHealth, string> = {
  paused: 'border-danger/30 bg-danger/10 text-danger',
  disabled: 'border-warning/30 bg-warning/10 text-warning',
  active: 'border-accent/30 bg-accent/10 text-accent',
  operational: 'border-success/30 bg-success/10 text-success',
  loading: 'border-separator bg-default text-muted',
};

function KpiCard({
  label,
  value,
  sublabel,
  icon,
  tone = 'default',
  onPress,
}: {
  readonly label: string;
  readonly value: ReactNode;
  readonly sublabel: string;
  readonly icon: ReactNode;
  readonly tone?: 'default' | 'accent' | 'success' | 'warning' | 'danger';
  readonly onPress: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onPress}
      className="group text-left rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
    >
      <Card className="h-full border border-separator transition-colors group-hover:border-border-secondary group-hover:bg-surface-hover/50">
        <Card.Content className="flex flex-col gap-3 p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted">{label}</span>
            <span
              className={`flex size-8 shrink-0 items-center justify-center rounded-lg ${ICON_TONE_CLASSES[tone]}`}
            >
              {icon}
            </span>
          </div>
          <div className="space-y-0.5">
            <div className="text-2xl font-semibold tracking-tight text-foreground tabular-nums">
              {value}
            </div>
            <div className="text-xs text-muted truncate">{sublabel}</div>
          </div>
        </Card.Content>
      </Card>
    </button>
  );
}

export function OverviewLoading() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-24 w-full rounded-2xl" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Skeleton className="h-28 rounded-2xl" />
        <Skeleton className="h-28 rounded-2xl" />
        <Skeleton className="h-28 rounded-2xl" />
        <Skeleton className="h-28 rounded-2xl" />
      </div>
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <Skeleton className="h-72 rounded-2xl xl:col-span-7" />
        <Skeleton className="h-72 rounded-2xl xl:col-span-5" />
      </div>
    </div>
  );
}

function PausedAlertBanner({
  pauseIssues,
  busy,
  onResume,
}: {
  readonly pauseIssues: readonly PauseIssueSummary[];
  readonly busy: boolean;
  readonly onResume: () => void;
}) {
  return (
    <Alert status="danger">
      <Alert.Indicator />
      <Alert.Content className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <Alert.Title>Automation halted by pause issue</Alert.Title>
          <Alert.Description>
            {pauseIssues.length > 0
              ? pauseIssues.map((issue) => (
                  <a
                    key={issue.number}
                    href={issue.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mr-3 inline-flex items-center gap-1 font-medium text-foreground underline underline-offset-2"
                  >
                    #{issue.number} · {issue.title}
                    <ArrowUpRight size={12} />
                  </a>
                ))
              : 'Close the pause issue or click Resume to restart sweeps.'}
          </Alert.Description>
        </div>
        <Button
          size="sm"
          variant="primary"
          isDisabled={busy}
          onPress={onResume}
          className="shrink-0"
        >
          <RotateCcw size={14} />
          Resume factory
        </Button>
      </Alert.Content>
    </Alert>
  );
}

function describeHeartbeat(
  health: FactoryHealth,
  latestSweep: Run | undefined,
  pauseIssues: readonly PauseIssueSummary[]
): { readonly title: string; readonly subtitle: string } {
  if (health === 'paused') {
    const refs = pauseIssues.map((i) => `#${i.number}`).join(', ');
    return {
      title: 'Factory is paused',
      subtitle: refs
        ? `Held by pause issue ${refs}. Dispatch, merge lane, and releases are stopped.`
        : 'An open factory-paused issue is halting dispatch and merges.',
    };
  }
  if (health === 'disabled') {
    return {
      title: 'Factory automation is disabled',
      subtitle:
        'FACTORY_ENABLED is set to false. Enable it in Settings to resume autonomous sweeps.',
    };
  }
  const active = latestSweep ? isRunActive(latestSweep) : false;
  const title = active
    ? latestSweep?.status === 'in_progress'
      ? 'Sweep in progress'
      : 'Sweep queued on clock'
    : 'Factory is operational';
  if (!latestSweep) return { title, subtitle: 'No sweeps recorded yet.' };
  const parsed = parseRunTitle(latestSweep.displayTitle);
  const label = parsed.subject
    ? `${parsed.workflow} · ${parsed.subject}`
    : parsed.workflow;
  return {
    title,
    subtitle: `${label} started ${formatRelativeTime(latestSweep.createdAt)} (${formatUtcTimestamp(latestSweep.createdAt)}).`,
  };
}

function HeartbeatCard({
  health,
  latestSweep,
  pauseIssues,
  onInspect,
}: {
  readonly health: FactoryHealth;
  readonly latestSweep: Run | undefined;
  readonly pauseIssues: readonly PauseIssueSummary[];
  readonly onInspect: (item: InspectableItem) => void;
}) {
  const sweepActive = latestSweep ? isRunActive(latestSweep) : false;
  const { title, subtitle } = describeHeartbeat(
    health,
    latestSweep,
    pauseIssues
  );
  return (
    <Card className="border border-separator">
      <Card.Content className="space-y-3.5 p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3.5 min-w-0">
            <div
              className={`mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-xl border ${HEARTBEAT_ICON_CLASSES[health]}`}
            >
              {health === 'paused' ? (
                <CirclePause size={18} />
              ) : (
                <Activity size={18} />
              )}
            </div>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold tracking-tight text-foreground">
                  {title}
                </h2>
                {latestSweep && <RunStatusChip run={latestSweep} />}
              </div>
              <p className="text-sm text-muted leading-relaxed">{subtitle}</p>
            </div>
          </div>

          {latestSweep && (
            <Button
              size="sm"
              variant="secondary"
              className="shrink-0 self-start sm:self-center"
              onPress={() => onInspect({ kind: 'run', item: latestSweep })}
            >
              Inspect latest sweep
            </Button>
          )}
        </div>

        {sweepActive && (
          <ProgressBar
            isIndeterminate
            color="accent"
            size="sm"
            aria-label="Factory sweep in progress"
          >
            <ProgressBar.Track>
              <ProgressBar.Fill />
            </ProgressBar.Track>
          </ProgressBar>
        )}
      </Card.Content>
    </Card>
  );
}

function OverviewKpiStrip({
  data,
  onNavigate,
  onOpenRunsFiltered,
}: {
  readonly data: Overview;
  readonly onNavigate: (page: PageId) => void;
  readonly onOpenRunsFiltered: (filter: 'failed' | 'all') => void;
}) {
  const buckets = bucketRuns(data.runs);
  const queueCount = data.queue?.length ?? 0;
  const triageCount = data.triage?.length ?? 0;
  const pulls = data.pulls ?? [];
  const armedCount = pulls.filter(isArmed).length;
  const metrics = sweepMetrics(data.factoryRuns);
  const reliabilityTone =
    metrics.passRate === null
      ? 'default'
      : metrics.passRate >= 90
        ? 'success'
        : 'warning';

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <KpiCard
        label="Ready Queue"
        value={queueCount}
        sublabel={
          triageCount > 0 ? `${triageCount} awaiting triage` : 'Triage clear'
        }
        icon={<Inbox size={16} />}
        tone={queueCount > 0 ? 'accent' : 'default'}
        onPress={() => onNavigate('issues')}
      />
      <KpiCard
        label="Merge Lane"
        value={armedCount}
        sublabel={`of ${pulls.length} open pull request${pulls.length === 1 ? '' : 's'} armed`}
        icon={<GitPullRequest size={16} />}
        tone={armedCount > 0 ? 'success' : 'default'}
        onPress={() => onNavigate('merge-lane')}
      />
      <KpiCard
        label="Sweep Reliability"
        value={metrics.passRate !== null ? `${metrics.passRate}%` : '—'}
        sublabel={
          metrics.completed > 0
            ? `${metrics.passed}/${metrics.completed} completed sweeps passed`
            : 'No completed sweeps yet'
        }
        icon={<ShieldCheck size={16} />}
        tone={reliabilityTone}
        onPress={() => onOpenRunsFiltered('all')}
      />
      <KpiCard
        label="Failing Workflows"
        value={buckets.failed.length}
        sublabel={
          buckets.failed.length > 0
            ? `${buckets.running.length} running · ${buckets.waiting.length} waiting`
            : `${buckets.success.length} passed in latest batch`
        }
        icon={
          buckets.failed.length > 0 ? (
            <CircleX size={16} />
          ) : (
            <CheckCircle2 size={16} />
          )
        }
        tone={buckets.failed.length > 0 ? 'danger' : 'success'}
        onPress={() =>
          onOpenRunsFiltered(buckets.failed.length > 0 ? 'failed' : 'all')
        }
      />
    </div>
  );
}

function AttentionWidget({
  failed,
  totalRuns,
  onOpenFailed,
  onInspect,
}: {
  readonly failed: readonly Run[];
  readonly totalRuns: number;
  readonly onOpenFailed: () => void;
  readonly onInspect: (item: InspectableItem) => void;
}) {
  return (
    <Widget>
      <Widget.Header>
        <div>
          <Widget.Title>Attention Required</Widget.Title>
          <Widget.Description>
            Recent GitHub Actions failures across this repository
          </Widget.Description>
        </div>
        {failed.length > 0 && (
          <Button size="sm" variant="ghost" onPress={onOpenFailed}>
            All failures
            <ArrowRight size={13} />
          </Button>
        )}
      </Widget.Header>
      <Widget.Content className="p-3">
        {failed.length === 0 ? (
          <EmptyState size="sm">
            <EmptyState.Header>
              <EmptyState.Media variant="icon">
                <CircleCheck size={20} className="text-success" />
              </EmptyState.Media>
              <EmptyState.Title>All workflows green</EmptyState.Title>
              <EmptyState.Description>
                No failing checks in the latest {totalRuns} workflow runs.
              </EmptyState.Description>
            </EmptyState.Header>
          </EmptyState>
        ) : (
          <div className="divide-y divide-separator">
            {failed.slice(0, 4).map((run) => {
              const parsed = parseRunTitle(run.displayTitle);
              return (
                <div
                  key={run.databaseId}
                  className="flex items-center justify-between gap-3 py-2.5 px-2 rounded-lg hover:bg-surface-hover/50 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => onInspect({ kind: 'run', item: run })}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <CircleX size={15} className="shrink-0 text-danger" />
                      <span className="truncate text-sm font-medium text-foreground">
                        {parsed.workflow}
                      </span>
                      {parsed.subject && (
                        <span className="truncate text-xs text-muted">
                          {parsed.subject}
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 pl-6 text-xs text-muted tabular-nums">
                      {run.event} · {formatRelativeTime(run.createdAt)} ·{' '}
                      {formatDuration(run.createdAt, run.updatedAt)}
                    </div>
                  </button>
                  <a
                    href={run.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-muted hover:text-foreground hover:bg-default transition-colors"
                  >
                    Logs
                    <ArrowUpRight size={12} />
                  </a>
                </div>
              );
            })}
          </div>
        )}
      </Widget.Content>
    </Widget>
  );
}

function MergeLaneSnapshotWidget({
  pulls,
  busy,
  onOpenMergeLane,
  onInspect,
  onToggleArm,
}: {
  readonly pulls: readonly Pull[];
  readonly busy: boolean;
  readonly onOpenMergeLane: () => void;
  readonly onInspect: (item: InspectableItem) => void;
  readonly onToggleArm: (pull: Pull) => void;
}) {
  const armedPulls = pulls.filter(isArmed);
  return (
    <Widget>
      <Widget.Header>
        <div>
          <Widget.Title>Merge Lane Snapshot</Widget.Title>
          <Widget.Description>
            Pull requests armed for automatic merge once checks pass
          </Widget.Description>
        </div>
        <Button size="sm" variant="ghost" onPress={onOpenMergeLane}>
          All {pulls.length} PRs
          <ArrowRight size={13} />
        </Button>
      </Widget.Header>
      <Widget.Content className="p-3">
        {armedPulls.length === 0 ? (
          <EmptyState size="sm">
            <EmptyState.Header>
              <EmptyState.Media variant="icon">
                <Zap size={20} />
              </EmptyState.Media>
              <EmptyState.Title>No pull requests armed</EmptyState.Title>
              <EmptyState.Description>
                {pulls.length > 0
                  ? `${pulls.length} open PR${pulls.length === 1 ? '' : 's'} waiting for review in the Merge Lane.`
                  : 'No open pull requests right now.'}
              </EmptyState.Description>
            </EmptyState.Header>
            {pulls.length > 0 && (
              <EmptyState.Content>
                <Button size="sm" variant="secondary" onPress={onOpenMergeLane}>
                  Review open PRs
                </Button>
              </EmptyState.Content>
            )}
          </EmptyState>
        ) : (
          <div className="divide-y divide-separator">
            {armedPulls.slice(0, 5).map((pull) => (
              <div
                key={pull.number}
                className="flex items-center justify-between gap-3 py-2.5 px-2 rounded-lg hover:bg-surface-hover/50 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => onInspect({ kind: 'pull', item: pull })}
                  className="min-w-0 flex-1 text-left space-y-1"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono text-xs text-muted shrink-0 tabular-nums">
                      #{pull.number}
                    </span>
                    <span className="truncate text-sm font-medium text-foreground">
                      {pull.title}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <AutoMergeChip pull={pull} />
                    <PullOriginChip pull={pull} />
                    <span className="inline-flex min-w-0 items-center gap-1 truncate font-mono text-xs text-muted">
                      <GitBranch size={11} className="shrink-0" />
                      <span className="truncate">{pull.headRefName}</span>
                    </span>
                  </div>
                </button>
                <Button
                  size="sm"
                  variant="ghost"
                  isDisabled={busy}
                  onPress={() => onToggleArm(pull)}
                  className="shrink-0 text-muted hover:text-danger"
                >
                  <LockOpen size={13} />
                  Disarm
                </Button>
              </div>
            ))}
          </div>
        )}
      </Widget.Content>
    </Widget>
  );
}

function timelineStatusFor(
  run: Run
): 'danger' | 'current' | 'success' | 'muted' {
  const bucket = classifyRun(run);
  if (bucket === 'failed') return 'danger';
  if (bucket === 'running' || bucket === 'waiting') return 'current';
  if (bucket === 'success') return 'success';
  return 'muted';
}

function SweepTimelineWidget({
  sweeps,
  nextQueuedNumber,
  onOpenRuns,
  onOpenPipeline,
  onInspect,
}: {
  readonly sweeps: readonly Run[];
  readonly nextQueuedNumber: number | undefined;
  readonly onOpenRuns: () => void;
  readonly onOpenPipeline: () => void;
  readonly onInspect: (item: InspectableItem) => void;
}) {
  return (
    <Widget>
      <Widget.Header>
        <div>
          <Widget.Title>Recent Factory Sweeps</Widget.Title>
          <Widget.Description>
            Scheduled &amp; manual runs of factory.yml
          </Widget.Description>
        </div>
        <Button size="sm" variant="ghost" onPress={onOpenRuns}>
          All runs
          <ArrowRight size={13} />
        </Button>
      </Widget.Header>
      <Widget.Content className="p-4">
        {sweeps.length === 0 ? (
          <EmptyState size="sm">
            <EmptyState.Header>
              <EmptyState.Media variant="icon">
                <Clock size={20} />
              </EmptyState.Media>
              <EmptyState.Title>No factory sweeps yet</EmptyState.Title>
              <EmptyState.Description>
                Dispatch a sweep from the top bar or wait for the 5-minute
                clock.
              </EmptyState.Description>
            </EmptyState.Header>
          </EmptyState>
        ) : (
          <Timeline density="compact">
            {sweeps.slice(0, 7).map((run) => {
              const parsed = parseRunTitle(run.displayTitle);
              const active = isRunActive(run);
              return (
                <Timeline.Item
                  key={run.databaseId}
                  status={timelineStatusFor(run)}
                >
                  <Timeline.Rail>
                    <Timeline.Marker />
                    <Timeline.Connector />
                  </Timeline.Rail>
                  <Timeline.Content className="min-w-0 pb-1">
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onInspect({ kind: 'run', item: run })}
                        className="min-w-0 text-left group"
                      >
                        <div className="truncate text-sm font-medium text-foreground group-hover:text-accent transition-colors">
                          {parsed.subject || parsed.workflow}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted tabular-nums">
                          <span>{formatRelativeTime(run.createdAt)}</span>
                          <span>·</span>
                          <span>
                            {formatDuration(
                              run.createdAt,
                              run.updatedAt,
                              Date.now(),
                              active
                            )}
                          </span>
                          <span>·</span>
                          <span className="font-mono">{run.event}</span>
                        </div>
                      </button>
                      <div className="shrink-0">
                        <RunStatusChip run={run} />
                      </div>
                    </div>
                  </Timeline.Content>
                </Timeline.Item>
              );
            })}
          </Timeline>
        )}
      </Widget.Content>
      {nextQueuedNumber !== undefined && (
        <Widget.Footer className="flex items-center justify-between px-4 py-2.5 text-xs text-muted border-t border-separator">
          <span className="inline-flex items-center gap-1.5">
            <Lock size={12} className="text-accent" />
            Next up: #{nextQueuedNumber}
          </span>
          <Button size="sm" variant="ghost" onPress={onOpenPipeline}>
            Open Pipeline
          </Button>
        </Widget.Footer>
      )}
    </Widget>
  );
}

export function OverviewView({
  data,
  health,
  busy,
  onNavigate,
  onOpenRunsFiltered,
  onInspect,
  onToggleArm,
  onResume,
}: {
  readonly data: Overview;
  readonly health: FactoryHealth;
  readonly busy: boolean;
  readonly onNavigate: (page: PageId) => void;
  readonly onOpenRunsFiltered: (filter: 'failed' | 'all') => void;
  readonly onInspect: (item: InspectableItem) => void;
  readonly onToggleArm: (pull: Pull) => void;
  readonly onResume: () => void;
}) {
  const buckets = bucketRuns(data.runs);
  const queue = sortedQueue(data.queue);
  const sweeps = data.factoryRuns ?? [];
  const pauseIssues = data.status?.pauseIssues ?? [];

  return (
    <div className="space-y-6">
      {data.status?.paused && (
        <PausedAlertBanner
          pauseIssues={pauseIssues}
          busy={busy}
          onResume={onResume}
        />
      )}

      <HeartbeatCard
        health={health}
        latestSweep={sweeps[0]}
        pauseIssues={pauseIssues}
        onInspect={onInspect}
      />

      <OverviewKpiStrip
        data={data}
        onNavigate={onNavigate}
        onOpenRunsFiltered={onOpenRunsFiltered}
      />

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12 items-start">
        <div className="space-y-5 xl:col-span-7">
          <AttentionWidget
            failed={buckets.failed}
            totalRuns={data.runs?.length ?? 0}
            onOpenFailed={() => onOpenRunsFiltered('failed')}
            onInspect={onInspect}
          />
          <MergeLaneSnapshotWidget
            pulls={data.pulls ?? []}
            busy={busy}
            onOpenMergeLane={() => onNavigate('merge-lane')}
            onInspect={onInspect}
            onToggleArm={onToggleArm}
          />
        </div>

        <div className="xl:col-span-5">
          <SweepTimelineWidget
            sweeps={sweeps}
            nextQueuedNumber={queue[0]?.number}
            onOpenRuns={() => onOpenRunsFiltered('all')}
            onOpenPipeline={() => onNavigate('pipeline')}
            onInspect={onInspect}
          />
        </div>
      </div>
    </div>
  );
}
