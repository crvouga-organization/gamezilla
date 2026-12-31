import {
  CircleCheck,
  CirclePause,
  CircleXmark,
  CodeMerge,
  ListCheck,
  Pulse,
  ShieldCheck,
} from '@gravity-ui/icons';
import { Card } from '@heroui/react';
import {
  factoryHealth,
  statusSummary,
} from '@platform/factory-console-shared/health';
import type { Overview } from '@platform/factory-console-shared/overview';
import { countRuns, reliability } from '@platform/factory-console-shared/runs';
import { ActionButton, type IconType } from './layout-parts';
import { HEALTH_TONE, RunChip, type Tone } from './status-chips';
import { useConsole } from './use-console';

const TINT: Readonly<Record<Tone, string>> = {
  default: 'bg-default text-muted',
  accent: 'bg-accent/15 text-accent',
  success: 'bg-success/15 text-success',
  warning: 'bg-warning/15 text-warning',
  danger: 'bg-danger/15 text-danger',
};

type StatProps = {
  readonly label: string;
  readonly value: string;
  readonly detail: string;
  readonly icon: IconType;
  readonly tone: Tone;
  readonly onPress: () => void;
};

function Stat({ label, value, detail, icon: Icon, tone, onPress }: StatProps) {
  return (
    <button
      type="button"
      onClick={onPress}
      className="flex min-w-0 flex-col gap-3 rounded-2xl border border-separator bg-surface p-4 text-left outline-none transition-colors hover:border-accent/50 focus-visible:ring-2 focus-visible:ring-focus"
    >
      <span className="flex w-full items-center justify-between gap-3">
        <span className="truncate text-xs font-medium text-muted">{label}</span>
        <span
          className={`flex size-7 shrink-0 items-center justify-center rounded-lg ${TINT[tone]}`}
        >
          <Icon width={14} height={14} aria-hidden="true" />
        </span>
      </span>
      <span className="text-2xl font-semibold leading-none text-foreground tabular-nums">
        {value}
      </span>
      <span className="w-full truncate text-xs text-muted">{detail}</span>
    </button>
  );
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

function workStats(overview: Overview): readonly Omit<StatProps, 'onPress'>[] {
  const queued = overview.queue?.length ?? 0;
  const triage = overview.triage?.length ?? 0;
  const requests = overview.requests ?? [];
  const merging = requests.filter((request) => request.autoMerge).length;
  return [
    {
      label: 'Queue',
      value: String(queued),
      detail: triage > 0 ? `${triage} in triage` : 'Triage is empty',
      icon: ListCheck,
      tone: queued > 0 ? 'accent' : 'default',
    },
    {
      label: 'Auto-merge',
      value: String(merging),
      detail: `of ${plural(requests.length, 'open pull request', 'open pull requests')}`,
      icon: CodeMerge,
      tone: merging > 0 ? 'success' : 'default',
    },
  ];
}

function passRateTone(percent: number | undefined): Tone {
  if (percent === undefined) return 'default';
  return percent >= 90 ? 'success' : 'warning';
}

function runStats(overview: Overview): readonly Omit<StatProps, 'onPress'>[] {
  const rate = reliability(overview.factoryRuns);
  const counts = countRuns(overview.runs);
  return [
    {
      label: 'Pass rate',
      value: rate.percent === undefined ? '—' : `${rate.percent}%`,
      detail:
        rate.finished > 0
          ? `${rate.passed} of ${plural(rate.finished, 'finished run', 'finished runs')} passed`
          : 'No finished runs yet',
      icon: ShieldCheck,
      tone: passRateTone(rate.percent),
    },
    {
      label: 'Failed runs',
      value: String(counts.failed),
      detail: `${counts.running} running · ${counts.waiting} queued`,
      icon: counts.failed > 0 ? CircleXmark : CircleCheck,
      tone: counts.failed > 0 ? 'danger' : 'success',
    },
  ];
}

export function Stats({ overview }: { readonly overview: Overview }) {
  const { navigate, showRuns } = useConsole();
  const [queue, merging] = workStats(overview);
  const [rate, failed] = runStats(overview);
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {queue && <Stat {...queue} onPress={() => navigate('work-items')} />}
      {merging && (
        <Stat {...merging} onPress={() => navigate('pull-requests')} />
      )}
      {rate && <Stat {...rate} onPress={() => showRuns('all')} />}
      {failed && <Stat {...failed} onPress={() => showRuns('failed')} />}
    </div>
  );
}

export function StatusCard({ overview }: { readonly overview: Overview }) {
  const { now, inspect } = useConsole();
  const health = factoryHealth(overview);
  const summary = statusSummary(overview, now);
  const latest = overview.factoryRuns?.[0];
  const Icon = health === 'paused' ? CirclePause : Pulse;
  return (
    <Card className="border border-separator">
      <Card.Content className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-4">
          <div
            className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${TINT[HEALTH_TONE[health]]}`}
          >
            <Icon width={18} height={18} aria-hidden="true" />
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <h2 className="text-base font-semibold text-foreground">
                {summary.title}
              </h2>
              {latest && <RunChip run={latest} />}
            </div>
            <p className="text-sm leading-relaxed text-muted">
              {summary.detail}
            </p>
          </div>
        </div>
        {latest && (
          <div className="shrink-0">
            <ActionButton
              icon={Pulse}
              label="View latest run"
              onPress={() => inspect({ kind: 'run', item: latest })}
            />
          </div>
        )}
      </Card.Content>
    </Card>
  );
}
