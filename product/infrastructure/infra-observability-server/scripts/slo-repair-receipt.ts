#!/usr/bin/env bun
// @io-wall-ok filesystem process environment
//
// Produces the signed `slo-repair-v1` receipt that Health's
// slo-failure-issues.ts requires before closing an SLO issue. For every
// open SLO issue that is no longer failing, this script independently
// re-runs the repair PR's regression test on the pre-repair commit (must
// fail) and on the repair commit (must pass), then binds the outcome to
// successful verification/deployment runs on the repair commit. The
// signing key is a GitHub environment secret (SLO_REPAIR_SIGNING_KEY,
// base64 DER PKCS#8 Ed25519); the matching public key is the repo variable
// SLO_REPAIR_PUBLIC_KEY. Without a key this is a no-op and closure stays
// held, as before.

import { spawnSync } from 'node:child_process';
import { createHash, createPrivateKey, sign } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { wallClock } from '@platform/clock-shared/wall';
import { isWorkItemsDocument } from '../src/alert-work-items-render';
import { sloIssueId } from '../src/slo-failure-issues';

const REPO_ROOT = resolve(import.meta.dir, '../../../..');
const MAX_REPAIRS = 12;
const TEST_TIMEOUT_MS = 120_000;

function printLine(text: string): void {
  process.stdout.write(`${text}\n`);
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function ghJson(args: readonly string[]): unknown {
  const run = spawnSync('gh', [...args], {
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
  if (run.status !== 0 || run.error)
    throw new Error(`gh ${args.join(' ')} failed`);
  return JSON.parse(run.stdout) as unknown;
}

function git(args: readonly string[], cwd = REPO_ROOT): string | null {
  const run = spawnSync('git', [...args], {
    cwd,
    encoding: 'utf8',
    timeout: 30_000,
    env: { ...process.env, GIT_NO_LAZY_FETCH: '1' },
  });
  return run.status === 0 && !run.error ? run.stdout : null;
}

function isoNow(): string {
  return new Date(wallClock.now()).toISOString();
}

type OpenIssue = {
  readonly number: number;
  readonly body: string;
  readonly openedAt: string;
  readonly updatedAt: string;
};

function listOpenIssues(repository: string): readonly OpenIssue[] {
  const parsed = ghJson([
    'api',
    `repos/${repository}/issues?state=open&labels=slo-failure&per_page=200`,
  ]);
  if (!Array.isArray(parsed)) return [];
  return parsed.flatMap((entry) => {
    if (
      !isRecord(entry) ||
      typeof entry['number'] !== 'number' ||
      typeof entry['body'] !== 'string'
    )
      return [];
    const openedAt =
      typeof entry['created_at'] === 'string' ? entry['created_at'] : '';
    const updatedAt =
      typeof entry['updated_at'] === 'string' ? entry['updated_at'] : '';
    if (!openedAt || !updatedAt) return [];
    return [
      { number: entry['number'], body: entry['body'], openedAt, updatedAt },
    ];
  });
}

function mergedRepairPr(
  repository: string,
  issue: OpenIssue
): { number: number; mergeCommitSha: string; mergedAt: string } | null {
  const timeline = ghJson([
    'api',
    `repos/${repository}/issues/${issue.number}/timeline?per_page=100`,
    '--paginate',
  ]);
  if (!Array.isArray(timeline)) return null;
  for (const event of timeline) {
    if (!isRecord(event) || event['event'] !== 'cross-referenced') continue;
    const source = isRecord(event['source']) ? event['source'] : null;
    const pr = source && isRecord(source['issue']) ? source['issue'] : null;
    if (
      !pr ||
      !isRecord(pr['pull_request']) ||
      typeof pr['body'] !== 'string' ||
      typeof pr['number'] !== 'number'
    )
      continue;
    if (!new RegExp(`(?:Refs|Fixes) #${issue.number}\\b`).test(pr['body']))
      continue;
    const detail = ghJson(['api', `repos/${repository}/pulls/${pr['number']}`]);
    if (
      !isRecord(detail) ||
      detail['merged_at'] === null ||
      typeof detail['merge_commit_sha'] !== 'string'
    )
      continue;
    return {
      number: pr['number'],
      mergeCommitSha: detail['merge_commit_sha'],
      mergedAt: detail['merged_at'] as string,
    };
  }
  return null;
}

function firstTestFile(repository: string, prNumber: number): string | null {
  const files = ghJson([
    'api',
    `repos/${repository}/pulls/${prNumber}/files?per_page=100`,
  ]);
  if (!Array.isArray(files)) return null;
  for (const file of files) {
    if (
      isRecord(file) &&
      typeof file['filename'] === 'string' &&
      /\.test\.tsx?$/.test(file['filename'])
    )
      return file['filename'];
  }
  return null;
}

function testNameAt(sha: string, path: string): string | null {
  const source = git(['show', `${sha}:${path}`]);
  const match = source?.match(/(?:^|\n)\s*(?:test|it)\s*\(\s*['"]([^'"]+)['"]/);
  return match?.[1] ?? null;
}

function runRegression(
  worktree: string,
  path: string
): { ok: boolean; at: string } {
  const before = isoNow();
  const run = spawnSync(process.execPath, ['test', path], {
    cwd: worktree,
    encoding: 'utf8',
    timeout: TEST_TIMEOUT_MS,
    env: { ...process.env, NO_COLOR: '1' },
  });
  return { ok: run.status === 0 && !run.error, at: before };
}

function successfulRunsOn(
  repository: string,
  sha: string,
  currentRunId: string,
  measuredAt: string
) {
  const parsed = ghJson([
    'api',
    `repos/${repository}/actions/runs?head_sha=${sha}&per_page=20`,
  ]);
  if (!isRecord(parsed) || !Array.isArray(parsed['workflow_runs'])) return [];
  return parsed['workflow_runs']
    .filter(
      (run): run is Readonly<Record<string, unknown>> =>
        isRecord(run) &&
        run['conclusion'] === 'success' &&
        typeof run['created_at'] === 'string' &&
        String(run['id']) !== currentRunId &&
        (run['created_at'] as string) <= measuredAt
    )
    .sort((a, b) =>
      String(a['created_at']).localeCompare(String(b['created_at']))
    );
}

function runRedGreen(
  parent: string,
  repairSha: string,
  path: string,
  testSource: string
): {
  red: { ok: boolean; at: string };
  green: { ok: boolean; at: string };
} | null {
  const root = mkdtempSync(join(tmpdir(), 'slo-repair-'));
  const redDir = join(root, 'red');
  const greenDir = join(root, 'green');
  try {
    if (git(['worktree', 'add', '--detach', redDir, parent]) === null)
      return null;
    if (git(['worktree', 'add', '--detach', greenDir, repairSha]) === null)
      return null;
    const redPath = join(redDir, path);
    mkdirSync(dirname(redPath), { recursive: true });
    writeFileSync(redPath, testSource);
    const red = runRegression(redDir, path);
    if (red.ok) return null; // test passes pre-repair: no red evidence
    const green = runRegression(greenDir, path);
    if (!green.ok || !(red.at < green.at)) return null;
    return { red, green };
  } finally {
    git(['worktree', 'remove', '--force', redDir]);
    git(['worktree', 'remove', '--force', greenDir]);
    git(['worktree', 'prune']);
  }
}

function verifyRepair(input: {
  repository: string;
  issue: OpenIssue;
  pr: { number: number; mergeCommitSha: string; mergedAt: string };
  measuredAt: string;
  currentRunId: string;
}) {
  const { repository, issue, pr, measuredAt, currentRunId } = input;
  const repairSha = pr.mergeCommitSha;
  if (!/^[0-9a-f]{40}$/.test(repairSha)) return null;
  if (git(['merge-base', '--is-ancestor', repairSha, 'HEAD']) === null)
    return null;
  const parent = git(['rev-parse', '--verify', `${repairSha}^1`])?.trim();
  if (!parent || !/^[0-9a-f]{40}$/.test(parent)) return null;
  const path = firstTestFile(repository, pr.number);
  if (!path) return null;
  const name = testNameAt(repairSha, path);
  if (!name) return null;
  const testSource = git(['show', `${repairSha}:${path}`]);
  if (!testSource) return null;
  const digest = createHash('sha256').update(testSource).digest('hex');
  const since = issue.body.match(/<!-- slo-failure-since:(\S+) -->/)?.[1];
  if (!since) return null;
  const runs = successfulRunsOn(
    repository,
    repairSha,
    currentRunId,
    measuredAt
  );
  if (runs.length === 0) return null;
  const verification = runs[0];
  const deployment = runs[runs.length - 1];
  if (!verification || !deployment) return null;
  const evidence = runRedGreen(parent, repairSha, path, testSource);
  if (!evidence) return null;
  return {
    issue: issue.number,
    id: sloIssueId(issue.body) as string,
    since,
    openedAt: issue.openedAt,
    updatedAt: issue.updatedAt,
    failedSha: parent,
    repairSha,
    red: {
      path,
      digest,
      name,
      sha: parent,
      result: 'assertion-failure',
      at: evidence.red.at,
    },
    green: {
      path,
      digest,
      name,
      sha: repairSha,
      result: 'success',
      at: evidence.green.at,
    },
    verification: {
      sha: repairSha,
      result: 'success',
      at: String(verification['created_at']),
      run: String(verification['id']),
    },
    deployment: {
      sha: repairSha,
      result: 'success',
      at: String(deployment['created_at']),
    },
  };
}

function main(env: NodeJS.ProcessEnv): void {
  const keyBase64 = env['SLO_REPAIR_SIGNING_KEY'] ?? '';
  if (!keyBase64) {
    printLine(
      '::warning title=SLO repair receipt::SLO_REPAIR_SIGNING_KEY is not provisioned; skipping receipt production (closure stays held).'
    );
    return;
  }
  const repository = env['GITHUB_REPOSITORY'] ?? '';
  const runId = env['GITHUB_RUN_ID'] ?? '';
  const runAttempt = env['GITHUB_RUN_ATTEMPT'] ?? '';
  if (!repository || !runId || !runAttempt)
    throw new Error(
      'GITHUB_REPOSITORY/GITHUB_RUN_ID/GITHUB_RUN_ATTEMPT are required'
    );
  const at = process.argv.indexOf('--dir');
  const dir = resolve(
    REPO_ROOT,
    at === -1
      ? '.cache/health-alerts'
      : (process.argv[at + 1] ?? '.cache/health-alerts')
  );
  const outAt = process.argv.indexOf('--out');
  const out = resolve(
    REPO_ROOT,
    outAt === -1
      ? '.cache/health-alerts/receipt.json'
      : (process.argv[outAt + 1] ?? '.cache/health-alerts/receipt.json')
  );
  const workItemsPath = resolve(dir, 'work-items.json');
  if (!existsSync(workItemsPath))
    throw new Error(
      'No work items were written, so no repair receipt can be signed'
    );
  const bytes = readFileSync(workItemsPath);
  const document = JSON.parse(bytes.toString('utf8')) as unknown;
  if (!isWorkItemsDocument(document))
    throw new Error('work-items.json is not a valid document');
  const failingIds = new Set(document.items.map((item) => item.id));
  const recovered = listOpenIssues(repository)
    .filter((issue) => {
      const id = sloIssueId(issue.body);
      return id !== null && !failingIds.has(id);
    })
    .slice(0, MAX_REPAIRS);

  const repairs: unknown[] = [];
  for (const issue of recovered) {
    const pr = mergedRepairPr(repository, issue);
    if (!pr) continue;
    const repair = verifyRepair({
      repository,
      issue,
      pr,
      measuredAt: document.generatedAt,
      currentRunId: runId,
    });
    if (repair) repairs.push(repair);
  }
  if (repairs.length === 0) {
    printLine(
      'slo repair receipt: no recovered issue has verified red/green evidence; no receipt written'
    );
    return;
  }
  signAndWrite({
    env,
    keyBase64,
    repository,
    runId,
    runAttempt,
    document,
    bytes,
    out,
    repairs,
  });
}

function signAndWrite(input: {
  env: NodeJS.ProcessEnv;
  keyBase64: string;
  repository: string;
  runId: string;
  runAttempt: string;
  document: { generatedAt: string };
  bytes: Buffer;
  out: string;
  repairs: readonly unknown[];
}): void {
  const {
    env,
    keyBase64,
    repository,
    runId,
    runAttempt,
    document,
    bytes,
    out,
    repairs,
  } = input;
  const payload = JSON.stringify({
    purpose: 'slo-repair-v1',
    repository,
    healthRun: `${env['GITHUB_SERVER_URL'] ?? 'https://github.com'}/${repository}/actions/runs/${runId}/attempts/${runAttempt}`,
    measuredAt: document.generatedAt,
    workItemsDigest: createHash('sha256').update(bytes).digest('hex'),
    repairs,
  });
  const key = createPrivateKey({
    key: Buffer.from(keyBase64, 'base64'),
    format: 'der',
    type: 'pkcs8',
  });
  if (key.asymmetricKeyType !== 'ed25519')
    throw new Error('SLO_REPAIR_SIGNING_KEY is not an Ed25519 key');
  const envelope = JSON.stringify({
    payload,
    signature: sign(null, Buffer.from(payload), key).toString('base64'),
  });
  mkdirSync(join(out, '..'), { recursive: true });
  writeFileSync(out, envelope);
  printLine(`slo repair receipt: signed ${repairs.length} repair(s) to ${out}`);
}

try {
  main(process.env);
} catch (error) {
  printLine(
    `::error title=SLO repair receipt::${error instanceof Error ? error.message : String(error)}`
  );
  process.exitCode = 1;
}
