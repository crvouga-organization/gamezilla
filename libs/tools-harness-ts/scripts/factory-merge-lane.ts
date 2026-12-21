#!/usr/bin/env bun
// @io-wall-ok clock process timers
import { spawnSync } from 'node:child_process';

const MINUTE = 60_000;
export const TURN_WINDOW_MS = 60 * MINUTE;
export const STALL_MS = 20 * MINUTE;
export const MAX_IN_FLIGHT = 2;
const HELD_LABEL = 'do-not-merge';
const FAILED = new Set([
  'ACTION_REQUIRED',
  'CANCELLED',
  'ERROR',
  'FAILURE',
  'STARTUP_FAILURE',
  'TIMED_OUT',
]);
const READY = new Set(['CLEAN', 'HAS_HOOKS', 'UNSTABLE']);
const MAIN_MERGE =
  /^Merge (?:branch 'main'|remote-tracking branch 'origin\/main')/;

export type LaneCheck = {
  readonly name: string;
  readonly result: string | null;
  readonly startedAt: string;
};

export type LanePull = {
  readonly number: number;
  readonly title: string;
  readonly branch: string;
  readonly head: string;
  readonly draft: boolean;
  readonly armed: boolean;
  readonly mergeable: string;
  readonly mergeState: string;
  readonly labels: readonly string[];
  readonly checks: readonly LaneCheck[];
  readonly commits: readonly {
    readonly at: string;
    readonly headline: string;
  }[];
};

export type LaneState =
  | 'held'
  | 'draft'
  | 'conflict'
  | 'failed'
  | 'unknown'
  | 'behind'
  | 'running'
  | 'stalled'
  | 'ready'
  | 'unarmed'
  | 'blocked'
  | 'settling';

const NEEDS_WORKER = new Set<LaneState>([
  'draft',
  'conflict',
  'failed',
  'stalled',
  'unarmed',
  'blocked',
]);

export type LanePlan = {
  readonly states: ReadonlyMap<number, LaneState>;
  readonly merge: LanePull | null;
  readonly update: LanePull | null;
};

function latestChecks(pull: LanePull): readonly LaneCheck[] {
  const latest = new Map<string, LaneCheck>();
  for (const check of pull.checks) {
    const known = latest.get(check.name);
    if (known === undefined || known.startedAt <= check.startedAt)
      latest.set(check.name, check);
  }
  return [...latest.values()];
}

function hasFailedCheck(pull: LanePull): boolean {
  return latestChecks(pull).some(
    ({ result }) => result !== null && FAILED.has(result)
  );
}

function hasRunningCheck(pull: LanePull): boolean {
  return latestChecks(pull).some(({ result }) => result === null);
}

function headAge(pull: LanePull, now: number): number {
  const times = [
    pull.commits.at(-1)?.at ?? '',
    ...pull.checks.map(({ startedAt }) => startedAt),
  ]
    .map(Date.parse)
    .filter(Number.isFinite);
  return times.length === 0 ? 0 : now - Math.max(...times);
}

export function turnsTaken(pull: LanePull, now: number): number {
  return pull.commits.filter(
    ({ at, headline }) =>
      MAIN_MERGE.test(headline) && now - Date.parse(at) < TURN_WINDOW_MS
  ).length;
}

function isHeadStale(pull: LanePull, now: number): boolean {
  return headAge(pull, now) >= STALL_MS;
}

function ownerState(pull: LanePull): LaneState | null {
  if (pull.labels.includes(HELD_LABEL)) return 'held';
  if (pull.draft) return 'draft';
  const conflicting = pull.mergeable === 'CONFLICTING';
  return conflicting || pull.mergeState === 'DIRTY' ? 'conflict' : null;
}

function branchState(pull: LanePull): LaneState | null {
  if (hasFailedCheck(pull)) return 'failed';
  if ([pull.mergeable, pull.mergeState].includes('UNKNOWN')) return 'unknown';
  return pull.mergeState === 'BEHIND' ? 'behind' : null;
}

function currentState(pull: LanePull, now: number): LaneState {
  const stale = isHeadStale(pull, now);
  if (pull.checks.length === 0 || hasRunningCheck(pull))
    return stale ? 'stalled' : 'running';
  if (READY.has(pull.mergeState)) return pull.armed ? 'ready' : 'unarmed';
  return stale ? 'blocked' : 'settling';
}

export function laneState(pull: LanePull, now: number): LaneState {
  return ownerState(pull) ?? branchState(pull) ?? currentState(pull, now);
}

export function planLane(pulls: readonly LanePull[], now: number): LanePlan {
  const states = new Map(
    pulls.map((pull) => [pull.number, laneState(pull, now)] as const)
  );
  const inState = (...wanted: readonly LaneState[]): readonly LanePull[] =>
    pulls
      .filter(({ number }) => wanted.includes(states.get(number) ?? 'unknown'))
      .toSorted((a, b) => a.number - b.number);
  const merge = inState('ready')[0] ?? null;
  const inFlight = inState('running', 'settling').filter(({ armed }) => armed);
  const busy =
    merge !== null ||
    inFlight.length >= MAX_IN_FLIGHT ||
    inFlight.some((pull) => turnsTaken(pull, now) <= 1);
  const next = inState('behind').toSorted(
    (a, b) => turnsTaken(a, now) - turnsTaken(b, now) || a.number - b.number
  )[0];
  return { states, merge, update: busy ? null : (next ?? null) };
}

export function laneReport(
  pulls: readonly LanePull[],
  states: LanePlan['states'],
  now: number
) {
  const rows = pulls.map((pull) => ({
    number: pull.number,
    title: pull.title,
    branch: pull.branch,
    head: pull.head,
    state: states.get(pull.number) ?? 'unknown',
    turns: turnsTaken(pull, now),
    checksRunning: hasRunningCheck(pull),
  }));
  return {
    needsWorker: rows.filter(({ state }) => NEEDS_WORKER.has(state)),
    queued: rows
      .filter(
        ({ state, checksRunning }) =>
          state === 'ready' || (state === 'behind' && !checksRunning)
      )
      .map(({ number }) => number),
    inFlight: rows
      .filter(({ state }) => state === 'running' || state === 'settling')
      .map(({ number }) => number),
    held: rows
      .filter(({ state }) => state === 'held')
      .map(({ number }) => number),
    openCount: rows.filter(({ state }) => state !== 'held' && state !== 'draft')
      .length,
  };
}

const QUERY = `query($owner:String!,$name:String!){repository(owner:$owner,name:$name){
pullRequests(states:OPEN,baseRefName:"main",first:50,orderBy:{field:CREATED_AT,direction:ASC}){nodes{
number title headRefName headRefOid isDraft mergeable mergeStateStatus autoMergeRequest{enabledAt}
labels(first:30){nodes{name}}
history:commits(last:30){nodes{commit{committedDate messageHeadline}}}
tip:commits(last:1){nodes{commit{statusCheckRollup{contexts(first:100){nodes{
... on CheckRun{name conclusion startedAt checkSuite{workflowRun{workflow{name}}}}
... on StatusContext{context state createdAt}}}}}}}
}}}}`;

const SHAPE = `[.data.repository.pullRequests.nodes[] | {
number, title, branch: .headRefName, head: .headRefOid, draft: .isDraft,
armed: (.autoMergeRequest != null), mergeable, mergeState: .mergeStateStatus,
labels: [.labels.nodes[].name],
commits: [.history.nodes[].commit | {at: .committedDate, headline: .messageHeadline}],
checks: [.tip.nodes[0].commit.statusCheckRollup.contexts.nodes[]? | {
name: (if .context then .context else "\\(.checkSuite.workflowRun.workflow.name // "")/\\(.name)" end),
result: (if .context then (if .state == "PENDING" or .state == "EXPECTED" then null else .state end) else .conclusion end),
startedAt: (.startedAt // .createdAt // "")}]}]`;

export type Gh = (args: readonly string[]) => {
  readonly ok: boolean;
  readonly text: string;
};

const runGh: Gh = (args) => {
  const run = spawnSync('gh', args, { encoding: 'utf8', timeout: 60_000 });
  return {
    ok: run.status === 0,
    text:
      (run.status === 0 ? run.stdout : run.stderr) || String(run.error ?? ''),
  };
};

export type LaneIo = {
  readonly gh: Gh;
  readonly now: () => number;
  readonly sleep: (ms: number) => Promise<void>;
};

const SETTLE_RETRIES = 5;
const SETTLE_MS = 5000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasTypes(
  value: unknown,
  types: Readonly<Record<string, string>>
): value is Record<string, unknown> {
  return (
    isRecord(value) &&
    Object.entries(types).every(([key, type]) => typeof value[key] === type)
  );
}

function isListOf(value: unknown, item: (entry: unknown) => boolean): boolean {
  return Array.isArray(value) && value.every(item);
}

function isCheck(value: unknown): boolean {
  return (
    hasTypes(value, { name: 'string', startedAt: 'string' }) &&
    (value['result'] === null || typeof value['result'] === 'string')
  );
}

function isLanePull(value: unknown): value is LanePull {
  return (
    hasTypes(value, {
      number: 'number',
      title: 'string',
      branch: 'string',
      head: 'string',
      draft: 'boolean',
      armed: 'boolean',
      mergeable: 'string',
      mergeState: 'string',
    }) &&
    isListOf(value['labels'], (label) => typeof label === 'string') &&
    isListOf(value['checks'], isCheck) &&
    isListOf(value['commits'], (commit) =>
      hasTypes(commit, { at: 'string', headline: 'string' })
    )
  );
}

function parsePulls(text: string): readonly LanePull[] {
  const value: unknown = JSON.parse(text);
  if (!Array.isArray(value) || !value.every(isLanePull))
    throw new Error('GitHub returned pull requests in an unknown shape.');
  return value;
}

function readPulls(repo: string, gh: Gh): readonly LanePull[] {
  const [owner, name] = repo.split('/');
  const read = gh([
    'api',
    'graphql',
    '-f',
    `query=${QUERY}`,
    '-f',
    `owner=${owner}`,
    '-f',
    `name=${name}`,
    '--jq',
    SHAPE,
  ]);
  if (!read.ok) throw new Error(`Cannot read pull requests: ${read.text}`);
  return parsePulls(read.text);
}

function readPlan(repo: string, io: LaneIo, merged: number | null) {
  const pulls = readPulls(repo, io.gh).filter(
    ({ number }) => number !== merged
  );
  return { pulls, plan: planLane(pulls, io.now()) };
}

function isMoving(plan: LanePlan, merged: number | null): boolean {
  const unknown = [...plan.states.values()].includes('unknown');
  return unknown || (merged !== null && plan.merge !== null);
}

async function readSettled(repo: string, io: LaneIo, merged: number | null) {
  let current = readPlan(repo, io, merged);
  for (let retry = 0; retry < SETTLE_RETRIES; retry += 1) {
    if (!isMoving(current.plan, merged)) break;
    await io.sleep(SETTLE_MS);
    current = readPlan(repo, io, merged);
  }
  return current;
}

export async function runLane(repo: string, io: LaneIo) {
  const errors: string[] = [];
  const act = (args: readonly string[]): boolean => {
    const done = io.gh([...args, '--repo', repo]);
    if (!done.ok) errors.push(`gh ${args.join(' ')}: ${done.text.trim()}`);
    return done.ok;
  };
  let merged: number | null = null;
  let { pulls, plan } = await readSettled(repo, io, null);
  const ready = plan.merge;
  if (
    ready !== null &&
    act([
      'pr',
      'merge',
      String(ready.number),
      '--squash',
      '--match-head-commit',
      ready.head,
    ])
  ) {
    merged = ready.number;
    ({ pulls, plan } = await readSettled(repo, io, merged));
  }
  for (const pull of pulls)
    if (plan.states.get(pull.number) === 'behind' && !pull.armed)
      act(['pr', 'merge', String(pull.number), '--auto', '--squash']);
  const next = plan.update;
  const updated =
    next !== null && act(['pr', 'update-branch', String(next.number)])
      ? next.number
      : null;
  return {
    merged,
    updated,
    ...laneReport(pulls, plan.states, io.now()),
    errors,
  };
}

if (import.meta.main) {
  const repo = process.argv[2] ?? '';
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) {
    console.error('Usage: factory-merge-lane.ts OWNER/REPO');
    process.exit(2);
  }
  const report = await runLane(repo, {
    gh: runGh,
    now: Date.now,
    sleep: (ms) => Bun.sleep(ms),
  });
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}
