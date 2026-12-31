import type { Issue, Overview, Pull, RawIssueLabel, Run } from './api';

export type RunBucket = 'waiting' | 'running' | 'success' | 'failed' | 'other';

export type FactoryHealth =
  | 'loading'
  | 'paused'
  | 'disabled'
  | 'active'
  | 'operational';

export type PullFilter = 'all' | 'armed' | 'unarmed' | 'factory' | 'human';
export type PullOriginFilter = 'all' | 'factory' | 'human';
export type RunStatusFilter = 'all' | 'active' | 'failed' | 'success' | 'other';

const WAITING_STATUSES = new Set(['queued', 'waiting', 'pending', 'requested']);
const FAILURE_CONCLUSIONS = new Set([
  'failure',
  'cancelled',
  'timed_out',
  'action_required',
  'startup_failure',
]);

export function classifyRun(run: Run): RunBucket {
  if (WAITING_STATUSES.has(run.status)) return 'waiting';
  if (run.status !== 'completed') return 'running';
  if (run.conclusion === 'success') return 'success';
  if (FAILURE_CONCLUSIONS.has(run.conclusion ?? '')) return 'failed';
  return 'other';
}

export function isRunActive(run: Run): boolean {
  const bucket = classifyRun(run);
  return bucket === 'waiting' || bucket === 'running';
}

export function bucketRuns(
  runs: readonly Run[] | undefined
): Record<RunBucket, Run[]> {
  const buckets: Record<RunBucket, Run[]> = {
    waiting: [],
    running: [],
    success: [],
    failed: [],
    other: [],
  };
  for (const run of runs ?? []) {
    buckets[classifyRun(run)].push(run);
  }
  return buckets;
}

export function matches(
  query: string,
  ...texts: (string | number | undefined | null)[]
): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return texts.some((value) =>
    value === undefined || value === null
      ? false
      : String(value).toLowerCase().includes(q)
  );
}

export function isFactoryPull(pull: Pull): boolean {
  return pull.author
    ? pull.author === 'factory'
    : pull.headRefName.startsWith('factory/');
}

export function isArmed(pull: Pull): boolean {
  return pull.autoMergeRequest !== null && pull.autoMergeRequest !== undefined;
}

export function variableOf(
  data:
    | {
        readonly variables?: readonly {
          readonly name: string;
          readonly value: string;
        }[];
      }
    | undefined,
  name: string
): string | undefined {
  return data?.variables?.find((v) => v.name === name)?.value;
}

export function sortedQueue(queue: readonly Issue[] | undefined): Issue[] {
  return [...(queue ?? [])].sort((a, b) => a.number - b.number);
}

export function normalizeLabels(
  labels: readonly RawIssueLabel[] | undefined
): string[] {
  if (!labels) return [];
  const names: string[] = [];
  for (const item of labels) {
    if (typeof item === 'string') {
      if (item.trim()) names.push(item.trim());
    } else if (item && typeof item.name === 'string' && item.name.trim()) {
      names.push(item.name.trim());
    }
  }
  return names;
}

export type IssueMeta = {
  readonly priority?: string;
  readonly domain?: string;
  readonly source?: string;
  readonly finding?: string;
  readonly labels: readonly string[];
};

export function extractIssueMeta(issue: Issue): IssueMeta {
  const labels = normalizeLabels(issue.labels);
  let priority: string | undefined;
  let domain: string | undefined;
  let source: string | undefined;
  let finding: string | undefined;

  for (const label of labels) {
    if (label.startsWith('priority:')) {
      priority = label.slice('priority:'.length).toUpperCase();
    } else if (label.startsWith('domain:')) {
      domain = label.slice('domain:'.length);
    } else if (label.startsWith('source:')) {
      source = label.slice('source:'.length);
    } else if (label.startsWith('finding:')) {
      finding = label.slice('finding:'.length);
    }
  }

  return {
    ...(priority ? { priority } : {}),
    ...(domain ? { domain } : {}),
    ...(source ? { source } : {}),
    ...(finding ? { finding } : {}),
    labels,
  };
}

export type ParsedRunTitle = {
  readonly workflow: string;
  readonly subject?: string;
};

export function parseRunTitle(displayTitle: string): ParsedRunTitle {
  const trimmed = displayTitle.trim();
  const separator = ' · ';
  const idx = trimmed.indexOf(separator);
  if (idx === -1) return { workflow: trimmed || 'Workflow run' };
  const workflow = trimmed.slice(0, idx).trim();
  const subject = trimmed.slice(idx + separator.length).trim();
  return subject ? { workflow, subject } : { workflow };
}

export function factoryHealthState(data: Overview | undefined): FactoryHealth {
  if (!data) return 'loading';
  if (data.status?.paused) return 'paused';
  const enabled = variableOf(data, 'FACTORY_ENABLED') === 'true';
  if (!enabled) return 'disabled';
  const latest = data.factoryRuns?.[0];
  if (latest && isRunActive(latest)) return 'active';
  return 'operational';
}

export type SweepMetrics = {
  readonly passed: number;
  readonly failed: number;
  readonly completed: number;
  readonly active: number;
  readonly passRate: number | null;
};

export function sweepMetrics(
  factoryRuns: readonly Run[] | undefined
): SweepMetrics {
  const runs = factoryRuns ?? [];
  let passed = 0;
  let failed = 0;
  let active = 0;
  for (const run of runs) {
    const bucket = classifyRun(run);
    if (bucket === 'waiting' || bucket === 'running') active += 1;
    else if (bucket === 'success') passed += 1;
    else if (bucket === 'failed') failed += 1;
  }
  const completed = passed + failed;
  const passRate =
    completed > 0 ? Math.round((passed / completed) * 100) : null;
  return { passed, failed, completed, active, passRate };
}

export function filterPulls(
  pulls: readonly Pull[] | undefined,
  filter: PullFilter,
  query: string
): Pull[] {
  return (pulls ?? []).filter((pull) => {
    if (filter === 'armed' && !isArmed(pull)) return false;
    if (filter === 'unarmed' && isArmed(pull)) return false;
    if (filter === 'factory' && !isFactoryPull(pull)) return false;
    if (filter === 'human' && isFactoryPull(pull)) return false;
    return matches(
      query,
      pull.number,
      `#${pull.number}`,
      pull.title,
      pull.headRefName
    );
  });
}

export function filterRuns(
  runs: readonly Run[] | undefined,
  statusFilter: RunStatusFilter,
  query: string
): Run[] {
  return (runs ?? []).filter((run) => {
    const bucket = classifyRun(run);
    if (
      statusFilter === 'active' &&
      bucket !== 'waiting' &&
      bucket !== 'running'
    )
      return false;
    if (statusFilter === 'failed' && bucket !== 'failed') return false;
    if (statusFilter === 'success' && bucket !== 'success') return false;
    if (statusFilter === 'other' && bucket !== 'other') return false;
    return matches(
      query,
      run.displayTitle,
      run.event,
      run.status,
      run.conclusion,
      run.databaseId
    );
  });
}

export function formatRelativeTime(
  iso: string | undefined,
  nowMs: number = Date.now()
): string {
  if (!iso) return '—';
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return iso;
  const diffSec = Math.max(0, Math.floor((nowMs - parsed) / 1000));
  if (diffSec < 45) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  return iso.slice(0, 10);
}

export function formatDuration(
  startIso: string | undefined,
  endIso: string | undefined,
  nowMs: number = Date.now(),
  isActive = false
): string {
  if (!startIso) return '—';
  const start = Date.parse(startIso);
  const end = isActive ? nowMs : endIso ? Date.parse(endIso) : NaN;
  if (Number.isNaN(start) || Number.isNaN(end)) return '—';
  const sec = Math.max(0, Math.floor((end - start) / 1000));
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  const remSec = sec % 60;
  if (min < 60) return remSec > 0 ? `${min}m ${remSec}s` : `${min}m`;
  const hr = Math.floor(min / 60);
  const remMin = min % 60;
  return remMin > 0 ? `${hr}h ${remMin}m` : `${hr}h`;
}

export function formatUtcTimestamp(iso: string | undefined): string {
  if (!iso) return '—';
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return iso;
  const d = new Date(parsed);
  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  const month = months[d.getUTCMonth()] ?? '';
  const day = d.getUTCDate();
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${month} ${day}, ${hh}:${mm} UTC`;
}
