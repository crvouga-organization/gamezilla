const MINUTE = 60_000;
const TURN_WINDOW_MS = 60 * MINUTE;
const STALL_MS = 20 * MINUTE;
const MAX_IN_FLIGHT = 2;

type Check = {
  readonly name: string;
  readonly state: 'passed' | 'failed' | 'running';
  readonly startedAt: string;
};
export type Integration =
  | 'clean'
  | 'behind'
  | 'conflict'
  | 'blocked'
  | 'unknown';
export type PullRequest = {
  readonly id: string;
  readonly handle: string;
  readonly title: string;
  readonly branch: string;
  readonly head: string;
  readonly author: 'factory' | 'person';
  readonly item?: string;
  readonly draft: boolean;
  readonly autoMerge: boolean;
  readonly held: boolean;
  readonly integration: Integration;
  readonly checks: readonly Check[];
  readonly commits: readonly {
    readonly at: string;
    readonly fromTrunk: boolean;
  }[];
  readonly excluded?: boolean;
  readonly uncertainHold?: boolean;
};

export type MergeState =
  | 'held'
  | 'draft'
  | 'conflict'
  | 'failed'
  | 'unknown'
  | 'behind'
  | 'running'
  | 'stalled'
  | 'ready'
  | 'auto-merge-off'
  | 'blocked'
  | 'settling';

const NEEDS_WORKER = new Set<MergeState>([
  'draft',
  'conflict',
  'failed',
  'stalled',
  'auto-merge-off',
  'blocked',
]);

export type MergePlan = {
  readonly states: ReadonlyMap<string, MergeState>;
  readonly merge: PullRequest | null;
  readonly update: PullRequest | null;
};

function latestChecks(request: PullRequest): readonly Check[] {
  const latest = new Map<string, Check>();
  for (const check of request.checks) {
    const known = latest.get(check.name);
    if (known === undefined || known.startedAt <= check.startedAt)
      latest.set(check.name, check);
  }
  return [...latest.values()];
}

function hasCheck(request: PullRequest, wanted: Check['state']): boolean {
  return latestChecks(request).some(({ state }) => state === wanted);
}

function headAge(request: PullRequest, now: number): number {
  const times = [
    request.commits.at(-1)?.at ?? '',
    ...request.checks.map(({ startedAt }) => startedAt),
  ]
    .map(Date.parse)
    .filter(Number.isFinite);
  return times.length === 0 ? 0 : now - Math.max(...times);
}

function turnsTaken(request: PullRequest, now: number): number {
  return request.commits.filter(
    ({ at, fromTrunk }) => fromTrunk && now - Date.parse(at) < TURN_WINDOW_MS
  ).length;
}

function ownerState(request: PullRequest): MergeState | null {
  if (request.uncertainHold || request.held) return 'held';
  if (request.draft) return 'draft';
  return request.integration === 'conflict' ? 'conflict' : null;
}

function branchState(request: PullRequest): MergeState | null {
  if (request.excluded) return 'blocked';
  if (hasCheck(request, 'failed')) return 'failed';
  if (request.integration === 'unknown') return 'unknown';
  return request.integration === 'behind' ? 'behind' : null;
}

function currentState(request: PullRequest, now: number): MergeState {
  const stale = headAge(request, now) >= STALL_MS;
  if (request.checks.length === 0 || hasCheck(request, 'running'))
    return stale ? 'stalled' : 'running';
  if (request.integration === 'clean')
    return request.autoMerge || request.author === 'factory'
      ? 'ready'
      : 'auto-merge-off';
  return stale ? 'blocked' : 'settling';
}

export function mergeState(request: PullRequest, now: number): MergeState {
  return (
    ownerState(request) ?? branchState(request) ?? currentState(request, now)
  );
}

export function failedAttempt(
  request: PullRequest,
  state: MergeState | undefined
): { readonly item: string; readonly checks: readonly string[] } | null {
  if (request.author !== 'factory' || request.item === undefined) return null;
  if (state === 'conflict') return { item: request.item, checks: [] };
  if (state !== 'failed' || hasCheck(request, 'running')) return null;
  return {
    item: request.item,
    checks: latestChecks(request)
      .filter((check) => check.state === 'failed')
      .map(({ name }) => name),
  };
}

const byId = (a: PullRequest, b: PullRequest) =>
  Number(a.id) - Number(b.id) || Number(a.id > b.id) - Number(a.id < b.id);

export function planMerges(
  requests: readonly PullRequest[],
  now: number
): MergePlan {
  const states = new Map(
    requests.map((request) => [request.id, mergeState(request, now)] as const)
  );
  const inState = (...wanted: readonly MergeState[]): readonly PullRequest[] =>
    requests
      .filter(({ id }) => wanted.includes(states.get(id) ?? 'unknown'))
      .toSorted(byId);
  const merge = inState('ready')[0] ?? null;
  const inFlight = inState('running', 'settling').filter(
    ({ autoMerge }) => autoMerge
  );
  const busy =
    merge !== null ||
    inFlight.length >= MAX_IN_FLIGHT ||
    inFlight.some((request) => turnsTaken(request, now) <= 1);
  const next = inState('behind').toSorted(
    (a, b) => turnsTaken(a, now) - turnsTaken(b, now) || byId(a, b)
  )[0];
  return { states, merge, update: busy ? null : (next ?? null) };
}

export function mergeReport(
  requests: readonly PullRequest[],
  states: MergePlan['states'],
  now: number
) {
  const rows = requests.map((request) => ({
    id: request.id,
    title: request.title,
    branch: request.branch,
    head: request.head,
    state: states.get(request.id) ?? 'unknown',
    turns: turnsTaken(request, now),
    checksRunning: hasCheck(request, 'running'),
    uncertainHold: request.uncertainHold,
  }));
  return {
    needsAttention: rows.filter(({ state }) => NEEDS_WORKER.has(state)),
    queued: rows
      .filter(
        ({ state, checksRunning }) =>
          state === 'ready' || (state === 'behind' && !checksRunning)
      )
      .map(({ id }) => id),
    inFlight: rows
      .filter(({ state }) => state === 'running' || state === 'settling')
      .map(({ id }) => id),
    held: rows.filter(({ state }) => state === 'held').map(({ id }) => id),
    openCount: rows.filter(
      ({ state, uncertainHold }) =>
        (state !== 'held' || uncertainHold) && state !== 'draft'
    ).length,
  };
}

export type MergeOutcome = ReturnType<typeof mergeReport> & {
  readonly merged: string | null;
  readonly updated: string | null;
  readonly retried: readonly string[];
  readonly errors: readonly string[];
};

export function mergeSummary(report: MergeOutcome): string {
  const list = (ids: readonly string[]) =>
    ids.map((id) => `#${id}`).join(', ') || 'none';
  return [
    '### Merge queue',
    '',
    `- Merged: ${list(report.merged === null ? [] : [report.merged])}`,
    `- Updated: ${list(report.updated === null ? [] : [report.updated])}`,
    `- Closed to try again: ${list(report.retried)}`,
    `- Running: ${list(report.inFlight)}`,
    `- Held: ${list(report.held)}`,
    ...report.needsAttention.map(
      ({ id, state }) => `- #${id} needs attention: ${state}`
    ),
    `- Errors: ${report.errors.length}`,
    '',
  ].join('\n');
}
