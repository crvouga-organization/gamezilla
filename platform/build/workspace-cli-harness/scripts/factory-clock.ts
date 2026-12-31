#!/usr/bin/env bun
// @io-wall-ok clock process timers
import { spawnSync } from 'node:child_process';
import {
  arrayOf,
  isSafeInteger,
  isString,
  objectOf,
  parseChecked,
} from './checked-shape';

const MINUTE = 60_000;
const MIN_TICK_MS = 4 * MINUTE;
const MONITORS_SLICE_MS = 15 * MINUTE;
const RELEASE_FRESH_MS = 30 * MINUTE;
const RECOVERY_TITLE = 'Monitors · promotion recovery';

const isRun = objectOf({
  id: isSafeInteger,
  attempt: isSafeInteger,
  event: isString,
  title: isString,
  status: isString,
  conclusion: isString,
  createdAt: isString,
  updatedAt: isString,
});
const isRuns = arrayOf(isRun);
const RUN =
  '{id, attempt: .run_attempt, event, title: .display_title, status, conclusion: (.conclusion // ""), createdAt: .created_at, updatedAt: .updated_at}';

export type FactoryRun = {
  readonly id: number;
  readonly attempt: number;
  readonly event: string;
  readonly title: string;
  readonly status: string;
  readonly conclusion: string;
  readonly createdAt: string;
  readonly updatedAt: string;
};

export type ClockIo = {
  readonly gh: (args: readonly string[]) => { ok: boolean; text: string };
  readonly now: () => number;
  readonly sleep: (ms: number) => Promise<void>;
};

export function shouldTick(
  self: FactoryRun,
  runs: readonly FactoryRun[],
  now: number
): boolean {
  const newer = runs.some(
    ({ event, id, status }) =>
      event !== 'issues' && id > self.id && status !== 'completed'
  );
  if (newer) return false;
  if (self.attempt === 1 && now - Date.parse(self.createdAt) < MIN_TICK_MS)
    throw new Error(
      'The factory-clock environment has no wait timer. Restore it, or sweeps would restart without a pause.'
    );
  return true;
}

export function monitorWake(
  monitors: readonly FactoryRun[],
  release: FactoryRun | undefined,
  now: number
): 'recover' | 'due' | null {
  const checked = monitors.find(
    ({ event, title }) => event === 'schedule' || title === RECOVERY_TITLE
  );
  if (
    release?.event === 'push' &&
    release.conclusion === 'failure' &&
    release.attempt === 1 &&
    now - Date.parse(release.createdAt) < RELEASE_FRESH_MS &&
    (checked?.createdAt ?? '') < release.updatedAt
  )
    return 'recover';
  const last = monitors[0];
  return last === undefined ||
    Math.floor(Date.parse(last.createdAt) / MONITORS_SLICE_MS) <
      Math.floor(now / MONITORS_SLICE_MS)
    ? 'due'
    : null;
}

async function retried(io: ClockIo, args: readonly string[]): Promise<string> {
  let result = io.gh(args);
  for (const delay of [5000, 15_000, 45_000]) {
    if (result.ok) return result.text;
    await io.sleep(delay);
    result = io.gh(args);
  }
  if (result.ok) return result.text;
  throw new Error(`gh ${args[0] ?? ''} failed: ${result.text.trim()}`);
}

async function runsOf(io: ClockIo, repo: string, workflow: string) {
  const text = await retried(io, [
    'api',
    `repos/${repo}/actions/workflows/${workflow}/runs?branch=main&per_page=30`,
    '--jq',
    `[.workflow_runs[] | ${RUN}]`,
  ]);
  return parseChecked(isRuns, text, `the ${workflow} runs`);
}

async function dispatch(
  io: ClockIo,
  repo: string,
  workflow: string,
  inputs: readonly string[] = []
): Promise<void> {
  await retried(io, [
    'workflow',
    'run',
    workflow,
    '--repo',
    repo,
    '--ref',
    'main',
    ...inputs,
  ]);
}

async function wakeMonitors(io: ClockIo, repo: string): Promise<string> {
  const paused = await retried(io, [
    'api',
    `repos/${repo}/issues?state=open&labels=factory-paused&per_page=100`,
    '--jq',
    '[.[] | select(.pull_request | not)] | length',
  ]);
  if (paused.trim() !== '0') return 'The factory is paused.';
  const monitors = await runsOf(io, repo, 'monitors.yml');
  const [release] = await runsOf(io, repo, 'deploy.yml');
  const wake = monitorWake(monitors, release, io.now());
  if (wake === null) return 'Monitors are on time.';
  await dispatch(
    io,
    repo,
    'monitors.yml',
    wake === 'recover' ? ['-f', 'recover_promotion=true'] : []
  );
  return wake === 'recover'
    ? 'Started promotion recovery.'
    : 'Started overdue monitors.';
}

export async function tick(
  io: ClockIo,
  repo: string,
  runId: number
): Promise<readonly string[]> {
  const self = parseChecked(
    isRun,
    await retried(io, [
      'api',
      `repos/${repo}/actions/runs/${runId}`,
      '--jq',
      RUN,
    ]),
    'this run'
  );
  if (!shouldTick(self, await runsOf(io, repo, 'factory.yml'), io.now()))
    return ['A newer sweep keeps the clock.'];
  await dispatch(io, repo, 'factory.yml');
  return ['Started the next sweep.', await wakeMonitors(io, repo)];
}

if (import.meta.main) {
  const [, , repo = '', id = ''] = process.argv;
  const runId = Number(id);
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || !/^\d+$/.test(id))
    throw new Error('Usage: factory-clock.ts OWNER/REPO RUN_ID');
  const lines = await tick(
    {
      gh: (args) => {
        const run = spawnSync('gh', [...args], {
          encoding: 'utf8',
          timeout: 30_000,
        });
        return {
          ok: run.status === 0,
          text: run.status === 0 ? run.stdout : run.stderr,
        };
      },
      now: Date.now,
      sleep: (ms) => Bun.sleep(ms),
    },
    repo,
    runId
  );
  process.stdout.write(`${lines.join('\n')}\n`);
}
