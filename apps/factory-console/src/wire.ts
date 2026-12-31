import type {
  ArmedPullSummary,
  Issue,
  Overview,
  PauseIssueSummary,
  Pull,
  RepoVariable,
  Run,
} from './api';

type Row = Readonly<Record<string, unknown>>;

const STATUS: Readonly<Record<string, string>> = {
  waiting: 'queued',
  running: 'in_progress',
  done: 'completed',
};
const CONCLUSION: Readonly<Record<string, string | null>> = {
  success: 'success',
  failure: 'failure',
  cancelled: 'cancelled',
  skipped: 'skipped',
  other: 'neutral',
  none: null,
};

function isRow(value: unknown): value is Row {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const text = (value: unknown): string =>
  typeof value === 'string' ? value : '';

function rows(value: unknown): readonly Row[] | undefined {
  return Array.isArray(value) ? value.filter(isRow) : undefined;
}

function texts(value: unknown): Readonly<Record<string, string>> {
  if (!isRow(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string'
    )
  );
}

function numbered(id: string): number {
  const number = Number(id);
  return Number.isSafeInteger(number) ? number : 0;
}

function ticket(row: Row): Issue {
  const id = text(row['id']);
  return {
    id,
    number: numbered(id),
    title: text(row['title']),
    url: text(row['url']),
    createdAt: text(row['createdAt']),
    labels: Array.isArray(row['labels'])
      ? row['labels'].filter((label) => typeof label === 'string')
      : [],
  };
}

function request(row: Row): Pull {
  const id = text(row['id']);
  return {
    id,
    number: numbered(id),
    title: text(row['title']),
    url: text(row['url']),
    headRefName: text(row['branch']),
    createdAt: text(row['createdAt']),
    author: row['author'] === 'factory' ? 'factory' : 'person',
    autoMergeRequest: row['autoMerge'] === true ? {} : null,
  };
}

function run(row: Row): Run {
  return {
    databaseId: typeof row['id'] === 'number' ? row['id'] : 0,
    displayTitle: text(row['title']),
    status: STATUS[text(row['phase'])] ?? 'completed',
    conclusion: CONCLUSION[text(row['outcome'])] ?? null,
    createdAt: text(row['createdAt']),
    updatedAt: text(row['updatedAt']),
    url: text(row['url']),
    event: text(row['trigger']),
  };
}

function summary(row: Row): PauseIssueSummary & ArmedPullSummary {
  const id = text(row['id']);
  return {
    id,
    number: numbered(id),
    title: text(row['title']),
    url: text(row['url']),
  };
}

function setting(row: Row): RepoVariable {
  return { name: text(row['name']), value: text(row['value']) };
}

function section<K extends string, T>(
  key: K,
  value: readonly Row[] | undefined,
  map: (row: Row) => T
): Partial<Record<K, readonly T[]>> {
  if (value === undefined) return {};
  const mapped: Partial<Record<K, readonly T[]>> = {};
  mapped[key] = value.map(map);
  return mapped;
}

function status(value: unknown): Overview['status'] {
  if (!isRow(value)) return undefined;
  return {
    paused: value['paused'] === true,
    pauseIssues: (rows(value['pauses']) ?? []).map(summary),
    armed: (rows(value['autoMerge']) ?? []).map(summary),
  };
}

export function toOverview(payload: unknown): Overview {
  if (!isRow(payload) || typeof payload['name'] !== 'string')
    throw new Error('Unexpected response from /api/overview.');
  const factoryStatus = status(payload['status']);
  return {
    repo: payload['name'],
    providers: texts(payload['providers']),
    links: texts(payload['links']),
    fetchedAt: text(payload['fetchedAt']),
    stale: payload['stale'] === true,
    errors: texts(payload['errors']),
    ...(factoryStatus ? { status: factoryStatus } : {}),
    ...section('variables', rows(payload['settings']), setting),
    ...section('queue', rows(payload['queue']), ticket),
    ...section('triage', rows(payload['triage']), ticket),
    ...section('pulls', rows(payload['requests']), request),
    ...section('factoryRuns', rows(payload['factoryRuns']), run),
    ...section('runs', rows(payload['runs']), run),
  };
}
