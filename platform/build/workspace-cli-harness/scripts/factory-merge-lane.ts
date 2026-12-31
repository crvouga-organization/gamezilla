#!/usr/bin/env bun
// @io-wall-ok clock process timers
import { spawnSync } from 'node:child_process';

export type { Gh, LaneCheck, LanePull } from './factory-lane-input';

import {
  FactoryPauseError,
  type Gh,
  type LaneCheck,
  type LanePull,
  readPulls,
} from './factory-lane-input';

const MINUTE = 60_000;
export const TURN_WINDOW_MS = 60 * MINUTE;
export const STALL_MS = 20 * MINUTE;
export const MAX_IN_FLIGHT = 2;
const HELD_LABEL = 'do-not-merge';
const FACTORY_BRANCH = 'factory/issue-';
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
  if (
    pull.uncertainHold ||
    pull.labels.some((label) => label.toLowerCase() === HELD_LABEL)
  )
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
    uncertainHold: pull.uncertainHold,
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
    openCount: rows.filter(
      ({ state, uncertainHold }) =>
        (state !== 'held' || uncertainHold) && state !== 'draft'
    ).length,
  };
}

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
  act: (pull: LanePull, args: readonly string[]) => boolean
) {
  const refused = new Set<number>();
  for (const pull of pulls) {
    if (plan.states.get(pull.number) !== 'behind' || pull.armed) continue;
    if (pull.branch.startsWith(FACTORY_BRANCH)) continue;
    if (
      !act(pull, [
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
  return pulls.filter((pull) => !refused.has(pull.number));
}

function confirmEligibility(repo: string, io: LaneIo, pull: LanePull) {
  const [fresh] = readPulls(repo, io.gh, pull.number).pulls;
  const now = io.now();
  if (
    !fresh ||
    fresh.number !== pull.number ||
    fresh.id !== pull.id ||
    fresh.head !== pull.head ||
    (pull.armed && !fresh.armed) ||
    laneState(fresh, now) !== laneState(pull, now)
  )
    throw new Error('PR eligibility changed');
}

function guardedAction(repo: string, io: LaneIo, errors: string[]) {
  const act = (pull: LanePull, args: readonly string[]): boolean => {
    try {
      confirmEligibility(repo, io, pull);
    } catch (error) {
      if (error instanceof FactoryPauseError) throw error;
      errors.push(`#${pull.number}: ${String(error)}`);
      return false;
    }
    const done = io.gh(args);
    if (!done.ok) errors.push(`gh ${args.join(' ')}: ${done.text.trim()}`);
    return done.ok;
  };
  return act;
}

export async function runLane(repo: string, io: LaneIo) {
  const errors: string[] = [];
  const act = guardedAction(repo, io, errors);
  let merged: number | null = null;
  let { pulls, plan, errors: skipped } = await readSettled(repo, io, null);
  const ready = plan.merge;
  if (
    ready !== null &&
    act(ready, [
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
  let candidates = armBehind(pulls, plan, act);
  let updated: number | null = null;
  for (let attempt = 0; attempt < pulls.length; attempt++) {
    const next = planLane(candidates, io.now()).update;
    if (!next) break;
    if (
      act(next, [
        'api',
        '--method',
        'PUT',
        `repos/${repo}/pulls/${next.number}/update-branch`,
        '-f',
        `expected_head_sha=${next.head}`,
      ])
    ) {
      updated = next.number;
      break;
    }
    if (!errors.at(-1)?.includes('(HTTP 422)')) break;
    candidates = candidates.filter((p) => p.number !== next.number);
  }
  return {
    merged,
    updated,
    ...laneReport(pulls, plan.states, io.now()),
    errors,
  };
}

type LaneOutcome = Awaited<ReturnType<typeof runLane>>;

export function laneSummary(report: LaneOutcome): string {
  const list = (numbers: readonly number[]) =>
    numbers.map((number) => `#${number}`).join(', ') || 'none';
  return [
    '### Merge lane',
    '',
    `- Merged: ${list(report.merged === null ? [] : [report.merged])}`,
    `- Updated: ${list(report.updated === null ? [] : [report.updated])}`,
    `- Running: ${list(report.inFlight)}`,
    `- Held: ${list(report.held)}`,
    ...report.needsWorker.map(
      ({ number, state }) => `- #${number} needs attention: ${state}`
    ),
    `- Errors: ${report.errors.length}`,
    '',
  ].join('\n');
}

export function waitsForGitHub(error: unknown): boolean {
  return (
    error instanceof FactoryPauseError ||
    /HTTP (?:408|429|5\d\d)|rate limit|timed out|ETIMEDOUT|ECONNRESET|connect|invalid character '<'|unexpected (?:EOF|end of JSON)/i.test(
      String(error)
    )
  );
}

if (import.meta.main) {
  const repo = process.argv[2] ?? '';
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) {
    console.error('Usage: factory-merge-lane.ts OWNER/REPO');
    process.exit(2);
  }
  try {
    const report = await runLane(repo, {
      gh: runGh,
      now: Date.now,
      sleep: (ms) => Bun.sleep(ms),
    });
    console.error(JSON.stringify(report, null, 2));
    process.stdout.write(laneSummary(report));
  } catch (error) {
    if (!waitsForGitHub(error)) throw error;
    console.error(
      `::warning::Merge lane waits for the next sweep: ${JSON.stringify(String(error))}`
    );
  }
}
