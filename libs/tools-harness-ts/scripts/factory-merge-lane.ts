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
  readonly id: string;
  readonly excluded?: boolean;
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

function ownerState(pull: LanePull): LaneState | null {
  if (pull.labels.some((label) => label.toLowerCase() === HELD_LABEL))
    return 'held';
  if (pull.draft) return 'draft';
  const conflicting = pull.mergeable === 'CONFLICTING';
  return conflicting || pull.mergeState === 'DIRTY' ? 'conflict' : null;
}

function branchState(pull: LanePull): LaneState | null {
  if (pull.excluded) return 'blocked';
  if (hasFailedCheck(pull)) return 'failed';
  if ([pull.mergeable, pull.mergeState].includes('UNKNOWN')) return 'unknown';
  return pull.mergeState === 'BEHIND' ? 'behind' : null;
}

function currentState(pull: LanePull, now: number): LaneState {
  const stale = headAge(pull, now) >= STALL_MS;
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
id number title body headRefName headRefOid isDraft mergeable mergeStateStatus autoMergeRequest{commitHeadline commitBody}
closingIssuesReferences(first:50){totalCount nodes{number repository{nameWithOwner} labels(first:100){totalCount nodes{name}}}}
labels(first:100){totalCount nodes{name}}
history:commits(last:30){nodes{commit{committedDate messageHeadline}}}
tip:commits(last:1){nodes{commit{statusCheckRollup{contexts(first:100){totalCount nodes{
... on CheckRun{name conclusion startedAt checkSuite{workflowRun{workflow{name}}}}
... on StatusContext{context state createdAt}}}}}}}
}}}}`;

const SHAPE = `[.data.repository.pullRequests.nodes[] | {
id, number, title, body, autoMergeRequest, closingIssuesReferences,
labelCount: .labels.totalCount, checkCount: .tip.nodes[0].commit.statusCheckRollup.contexts.totalCount,
branch: .headRefName, head: .headRefOid, draft: .isDraft,
armed: (.autoMergeRequest != null), mergeable, mergeState: .mergeStateStatus,
labels: (if (.labels.nodes | type) == "array" then [.labels.nodes[].name] else null end),
commits: [.history.nodes[]?.commit | {at: .committedDate, headline: .messageHeadline}],
checks: (.tip.nodes[0].commit.statusCheckRollup.contexts.nodes | if type == "array" then [.[] | {
name: (if .context then .context elif .name then "\\(.checkSuite.workflowRun.workflow.name // "")/\\(.name)" else null end),
result: (if .context then (if .state == "PENDING" or .state == "EXPECTED" then null else .state end) else .conclusion end),
startedAt: (.startedAt // .createdAt // "")}] else null end)}]`;

export type Gh = (args: readonly string[]) => {
  readonly ok: boolean;
  readonly text: string;
};

const runGh: Gh = (args) => {
  const run = spawnSync('gh', args, {
    encoding: 'utf8',
    timeout: 60_000,
    maxBuffer: 16 * 1024 * 1024,
  });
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

function isLanePull(
  value: unknown
): value is LanePull & Record<string, unknown> {
  return (
    hasTypes(value, {
      id: 'string',
      number: 'number',
      title: 'string',
      branch: 'string',
      head: 'string',
      draft: 'boolean',
      armed: 'boolean',
      mergeable: 'string',
      mergeState: 'string',
    }) &&
    isListOf(
      value['labels'],
      (label) => typeof label === 'string' && label.length > 0
    ) &&
    isListOf(value['checks'], isCheck) &&
    isListOf(value['commits'], (commit) =>
      hasTypes(commit, { at: 'string', headline: 'string' })
    )
  );
}

function complete(connection: unknown): unknown[] {
  if (
    !isRecord(connection) ||
    !Array.isArray(connection['nodes']) ||
    connection['nodes'].length !== connection['totalCount']
  )
    throw new Error('Incomplete issue metadata');
  return connection['nodes'];
}

function checkLabels(labels: unknown[]) {
  for (const label of labels) {
    if (!hasTypes(label, { name: 'string' }) || !label['name'])
      throw new Error('Invalid issue label');
    if (String(label['name']).toLowerCase() === 'slo-failure')
      throw new Error('Closing an SLO incident');
  }
}

function linkedIssues(connection: unknown, local: string) {
  const checked = new Set<number>();
  for (const issue of complete(connection)) {
    if (!isRecord(issue) || !isRecord(issue['repository']))
      throw new Error('Invalid issue');
    const name = issue['repository']['nameWithOwner'];
    const number = issue['number'];
    if (
      typeof name !== 'string' ||
      !name ||
      typeof number !== 'number' ||
      !Number.isSafeInteger(number) ||
      number < 1
    )
      throw new Error('Invalid issue');
    checkLabels(complete(issue['labels']));
    if (name.toLowerCase() === local) checked.add(number);
  }
  return checked;
}

function checkMessages(
  messages: unknown[],
  local: string,
  checked: Set<number>,
  gh: Gh
) {
  const targets = new Set<number>();
  for (const message of messages) {
    if (message === null) continue;
    if (typeof message !== 'string') throw new Error('Missing squash metadata');
    addTargets(message, local, checked, targets);
  }
  if (targets.size > 50) throw new Error('Too many closing references');
  for (const id of targets) checkTarget(local, id, gh);
}

function addTargets(
  message: string,
  local: string,
  checked: Set<number>,
  targets: Set<number>
) {
  const directive =
    /\b(?:close[sd]?|fix(?:es|ed)?|resolve[sd]?):?\s+(?:(?:https?:\/\/github\.com\/)?([\w.-]+\/[\w.-]+))?(?:#|\/issues\/)(\d+)\b/gi;
  for (const [, project, number] of message.matchAll(directive)) {
    if (project && project.toLowerCase() !== local) continue;
    const id = Number(number);
    if (!Number.isSafeInteger(id) || id < 1)
      throw new Error('Invalid closing reference');
    if (!checked.has(id)) targets.add(id);
  }
}

function checkTarget(local: string, id: number, gh: Gh) {
  const read = gh([
    'api',
    '--paginate',
    '--slurp',
    `repos/${local}/issues/${id}/labels?per_page=100`,
  ]);
  if (!read.ok) throw new Error(`Cannot read labels for #${id}`);
  const pages: unknown = JSON.parse(read.text);
  if (!Array.isArray(pages) || !pages.length || !pages.every(Array.isArray))
    throw new Error('Invalid label pages');
  checkLabels(pages.flat());
}

function overrides(row: LanePull & Record<string, unknown>) {
  const auto = row['autoMergeRequest'];
  if (row.armed !== (auto !== null) || (auto !== null && !isRecord(auto)))
    throw new Error('Invalid auto-merge metadata');
  return auto ? [auto['commitHeadline'], auto['commitBody']] : [];
}

function validatePull(
  row: Record<string, unknown>,
  repo: string,
  gh: Gh
): LanePull {
  if (
    !isLanePull(row) ||
    !row.id ||
    !row.head ||
    !Number.isSafeInteger(row.number) ||
    row.number < 1 ||
    row.labels.length !== row['labelCount'] ||
    row.checks.length !== row['checkCount'] ||
    typeof row['body'] !== 'string'
  )
    throw new Error('Incomplete PR metadata');
  const local = repo.toLowerCase();
  const checked = linkedIssues(row['closingIssuesReferences'], local);
  checkMessages(
    [row.title, row['body'], ...overrides(row)],
    local,
    checked,
    gh
  );
  return row;
}

function parsePulls(text: string, repo: string, gh: Gh) {
  const value: unknown = JSON.parse(text);
  if (!Array.isArray(value))
    throw new Error('GitHub returned pull requests in an unknown shape.');
  const pulls: LanePull[] = [];
  const errors: string[] = [];
  for (const row of value) {
    if (!isRecord(row) || typeof row['number'] !== 'number')
      throw new Error('GitHub returned pull requests in an unknown shape.');
    try {
      pulls.push(validatePull(row, repo, gh));
    } catch (error) {
      if (isLanePull(row)) pulls.push({ ...row, excluded: true });
      errors.push(`#${row['number']}: ${String(error)}`);
    }
  }
  return { pulls, errors };
}

function readPulls(repo: string, gh: Gh) {
  const [owner, name] = repo.split('/');
  const fields = [`query=${QUERY}`, `owner=${owner}`, `name=${name}`];
  const read = gh([
    'api',
    'graphql',
    ...fields.flatMap((field) => ['-f', field]),
    '--jq',
    SHAPE,
  ]);
  if (!read.ok) throw new Error(`Cannot read pull requests: ${read.text}`);
  return parsePulls(read.text, repo, gh);
}

function readPlan(repo: string, io: LaneIo, merged: number | null) {
  const snapshot = readPulls(repo, io.gh);
  const pulls = snapshot.pulls.filter(({ number }) => number !== merged);
  return { errors: snapshot.errors, pulls, plan: planLane(pulls, io.now()) };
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

const ENABLE = `mutation($id:ID!,$head:GitObjectID!){
enablePullRequestAutoMerge(input:{pullRequestId:$id,expectedHeadOid:$head,mergeMethod:SQUASH}){
pullRequest{number}}}`;

function armBehind(
  pulls: readonly LanePull[],
  plan: LanePlan,
  io: LaneIo,
  act: (args: readonly string[]) => boolean
) {
  const refused = new Set<number>();
  for (const pull of pulls) {
    if (plan.states.get(pull.number) !== 'behind' || pull.armed) continue;
    if (
      !act([
        'api',
        'graphql',
        '-f',
        `query=${ENABLE}`,
        '-f',
        `id=${pull.id}`,
        '-f',
        `head=${pull.head}`,
      ])
    )
      refused.add(pull.number);
  }
  return refused.size
    ? planLane(
        pulls.filter((pull) => !refused.has(pull.number)),
        io.now()
      ).update
    : plan.update;
}

export async function runLane(repo: string, io: LaneIo) {
  const errors: string[] = [];
  const act = (args: readonly string[]): boolean => {
    const done = io.gh(args);
    if (!done.ok) errors.push(`gh ${args.join(' ')}: ${done.text.trim()}`);
    return done.ok;
  };
  let merged: number | null = null;
  let { pulls, plan, errors: skipped } = await readSettled(repo, io, null);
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
      '--repo',
      repo,
    ])
  ) {
    merged = ready.number;
    ({ pulls, plan, errors: skipped } = await readSettled(repo, io, merged));
  }
  errors.push(...skipped);
  const next = armBehind(pulls, plan, io, act);
  const updated =
    next &&
    act([
      'api',
      '--method',
      'PUT',
      `repos/${repo}/pulls/${next.number}/update-branch`,
      '-f',
      `expected_head_sha=${next.head}`,
    ])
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
