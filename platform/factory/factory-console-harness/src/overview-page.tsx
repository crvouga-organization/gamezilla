import {
  ArrowRight,
  CircleCheck,
  CirclePause,
  Clock,
  CodePullRequest,
} from '@gravity-ui/icons';
import { Skeleton } from '@heroui/react';
import { Timeline } from '@heroui-pro/react/timeline';
import type { Overview, Run } from '@platform/factory-console-shared/overview';
import {
  filterRuns,
  type RunState,
  runDuration,
  runState,
  runTitle,
  triggerText,
} from '@platform/factory-console-shared/runs';
import {
  relativeTime,
  utcTime,
} from '@platform/factory-console-shared/time-text';
import type { ReactNode } from 'react';
import {
  ActionButton,
  Empty,
  ItemButton,
  OpenLink,
  Panel,
} from './layout-parts';
import { Stats, StatusCard } from './overview-panels';
import { AuthorChip, AutoMergeChip, RunChip } from './status-chips';
import { useConsole } from './use-console';

const SHOWN = 5;

type MarkerStatus = 'current' | 'danger' | 'default' | 'success' | 'warning';

const MARKER: Readonly<Record<RunState, MarkerStatus>> = {
  waiting: 'warning',
  running: 'current',
  passed: 'success',
  failed: 'danger',
  other: 'default',
};

function Row({ children }: { readonly children: ReactNode }) {
  return (
    <li className="flex min-w-0 items-center gap-4 px-4 py-3">{children}</li>
  );
}

function Rows({ children }: { readonly children: ReactNode }) {
  return <ul className="divide-y divide-separator">{children}</ul>;
}

function runDetail(run: Run, now: number): string {
  return `${relativeTime(run.createdAt, now)} · ${runDuration(run, now)} · ${triggerText(run)}`;
}

function RunRow({ run }: { readonly run: Run }) {
  const { now, inspect } = useConsole();
  const title = runTitle(run.title);
  return (
    <Row>
      <div className="min-w-0 flex-1">
        <ItemButton
          title={
            title.subject
              ? `${title.pipeline} · ${title.subject}`
              : title.pipeline
          }
          detail={
            <span className="truncate tabular-nums">{runDetail(run, now)}</span>
          }
          onPress={() => inspect({ kind: 'run', item: run })}
        />
      </div>
      <RunChip run={run} />
      <OpenLink href={run.url} label="Open run" />
    </Row>
  );
}

function AttentionPanel({ overview }: { readonly overview: Overview }) {
  const { showRuns } = useConsole();
  const failed = filterRuns(overview.runs, 'failed', '');
  const pauses = overview.status?.pauses ?? [];
  const quiet = failed.length === 0 && pauses.length === 0;
  return (
    <Panel
      title="Needs attention"
      description="Open pauses and failed runs."
      flush
      action={
        failed.length > SHOWN && (
          <ActionButton
            icon={ArrowRight}
            label="All failed runs"
            tone="ghost"
            onPress={() => showRuns('failed')}
          />
        )
      }
    >
      {quiet ? (
        <Empty
          icon={CircleCheck}
          title="Nothing needs attention"
          description="No open pauses and no failed runs."
        />
      ) : (
        <Rows>
          {pauses.map((pause) => (
            <Row key={pause.id}>
              <CirclePause
                width={16}
                height={16}
                aria-hidden="true"
                className="shrink-0 text-danger"
              />
              <span className="min-w-0 flex-1 truncate text-sm text-foreground">
                {pause.title}
              </span>
              <OpenLink href={pause.url} label="Open pause" />
            </Row>
          ))}
          {failed.slice(0, SHOWN).map((run) => (
            <RunRow key={run.id} run={run} />
          ))}
        </Rows>
      )}
    </Panel>
  );
}

function TimelineRun({ run }: { readonly run: Run }) {
  const { now, inspect } = useConsole();
  return (
    <Timeline.Item status={MARKER[runState(run)]}>
      <Timeline.Rail>
        <Timeline.Marker />
        <Timeline.Connector />
      </Timeline.Rail>
      <Timeline.Content className="min-w-0 pb-2">
        <div className="flex min-w-0 items-center gap-4">
          <div className="min-w-0 flex-1">
            <ItemButton
              title={utcTime(run.createdAt)}
              detail={
                <span className="truncate tabular-nums">
                  {runDetail(run, now)}
                </span>
              }
              onPress={() => inspect({ kind: 'run', item: run })}
            />
          </div>
          <RunChip run={run} />
        </div>
      </Timeline.Content>
    </Timeline.Item>
  );
}

function RecentRunsPanel({ overview }: { readonly overview: Overview }) {
  const { showRuns } = useConsole();
  const runs = (overview.factoryRuns ?? []).slice(0, SHOWN + 1);
  return (
    <Panel
      title="Recent factory runs"
      description="The latest runs of the factory pipeline."
      action={
        <ActionButton
          icon={ArrowRight}
          label="All runs"
          tone="ghost"
          onPress={() => showRuns('all')}
        />
      }
    >
      {runs.length === 0 ? (
        <Empty
          icon={Clock}
          title="No runs yet"
          description="Start a run or wait for the next scheduled one."
        />
      ) : (
        <Timeline density="compact">
          {runs.map((run) => (
            <TimelineRun key={run.id} run={run} />
          ))}
        </Timeline>
      )}
    </Panel>
  );
}

function PullRequestsPanel({ overview }: { readonly overview: Overview }) {
  const { navigate, inspect, now } = useConsole();
  const requests = (overview.requests ?? []).slice(0, SHOWN);
  return (
    <Panel
      title="Open pull requests"
      description="The newest pull requests and whether they merge by themselves."
      flush
      action={
        <ActionButton
          icon={ArrowRight}
          label="All pull requests"
          tone="ghost"
          onPress={() => navigate('pull-requests')}
        />
      }
    >
      {requests.length === 0 ? (
        <Empty
          icon={CodePullRequest}
          title="No open pull requests"
          description="Pull requests appear here when the factory or a person opens one."
        />
      ) : (
        <Rows>
          {requests.map((request) => (
            <Row key={request.id}>
              <div className="min-w-0 flex-1">
                <ItemButton
                  id={`#${request.id}`}
                  title={request.title}
                  detail={
                    <span className="truncate">
                      Opened {relativeTime(request.createdAt, now)}
                    </span>
                  }
                  onPress={() =>
                    inspect({ kind: 'pull-request', item: request })
                  }
                />
              </div>
              <span className="hidden sm:inline-flex">
                <AuthorChip request={request} />
              </span>
              <AutoMergeChip request={request} />
            </Row>
          ))}
        </Rows>
      )}
    </Panel>
  );
}

export function OverviewPage({ overview }: { readonly overview: Overview }) {
  return (
    <>
      <StatusCard overview={overview} />
      <Stats overview={overview} />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <AttentionPanel overview={overview} />
        <RecentRunsPanel overview={overview} />
      </div>
      <PullRequestsPanel overview={overview} />
    </>
  );
}

export function LoadingPage() {
  return (
    <div aria-busy="true" className="flex flex-col gap-6">
      <Skeleton className="h-24 rounded-2xl" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Skeleton className="h-28 rounded-2xl" />
        <Skeleton className="h-28 rounded-2xl" />
        <Skeleton className="h-28 rounded-2xl" />
        <Skeleton className="h-28 rounded-2xl" />
      </div>
      <Skeleton className="h-72 rounded-2xl" />
    </div>
  );
}
