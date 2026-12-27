#!/usr/bin/env bun
// @io-wall-ok filesystem process environment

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
import type { WorkItemsDocument } from '../src/alert-work-items';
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

function str(
  record: Readonly<Record<string, unknown>>,
  key: string
): string | null {
  const value = record[key];
  return typeof value === 'string' ? value : null;
}

function num(
  record: Readonly<Record<string, unknown>>,
  key: string
): number | null {
  const value = record[key];
  return typeof value === 'number' ? value : null;
}

function ghJson(args: readonly string[]): unknown {
  const run = spawnSync('gh', [...args], {
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
  if (run.status !== 0 || run.error)
    throw new Error(`gh ${args.join(' ')} failed`);
  const parsed: unknown = JSON.parse(run.stdout);
  return parsed;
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

function argValue(flag: string, fallback: string): string {
  const at = process.argv.indexOf(flag);
  return at === -1 ? fallback : (process.argv[at + 1] ?? fallback);
}

type OpenIssue = {
  readonly number: number;
  readonly body: string;
  readonly openedAt: string;
  readonly updatedAt: string;
};

function openIssueOf(entry: unknown): OpenIssue | null {
  if (!isRecord(entry)) return null;
  const number = num(entry, 'number');
  const body = str(entry, 'body');
  const openedAt = str(entry, 'created_at');
  const updatedAt = str(entry, 'updated_at');
  if (number === null || body === null || !openedAt || !updatedAt) return null;
  return { number, body, openedAt, updatedAt };
}

function listOpenIssues(repository: string): readonly OpenIssue[] {
  const parsed = ghJson([
    'api',
    `repos/${repository}/issues?state=open&labels=slo-failure&per_page=200`,
  ]);
  if (!Array.isArray(parsed)) return [];
  return parsed.flatMap((entry) => {
    const issue = openIssueOf(entry);
    return issue === null ? [] : [issue];
  });
}

function crossRefPr(event: unknown): { number: number; body: string } | null {
  if (!isRecord(event) || event['event'] !== 'cross-referenced') return null;
  const source = event['source'];
  if (!isRecord(source) || !isRecord(source['issue'])) return null;
  const pr = source['issue'];
  if (!isRecord(pr['pull_request'])) return null;
  const number = num(pr, 'number');
  const body = str(pr, 'body');
  if (number === null || body === null) return null;
  return { number, body };
}

function mergedPrDetail(
  repository: string,
  number: number
): { number: number; mergeCommitSha: string; mergedAt: string } | null {
  const detail = ghJson(['api', `repos/${repository}/pulls/${number}`]);
  if (!isRecord(detail)) return null;
  const mergeCommitSha = str(detail, 'merge_commit_sha');
  const mergedAt = str(detail, 'merged_at');
  if (!mergeCommitSha || !mergedAt) return null;
  return { number, mergeCommitSha, mergedAt };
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
    const pr = crossRefPr(event);
    if (pr === null) continue;
    if (!new RegExp(`(?:Refs|Fixes) #${issue.number}\\b`).test(pr.body))
      continue;
    const merged = mergedPrDetail(repository, pr.number);
    if (merged !== null) return merged;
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
    if (!isRecord(file)) continue;
    const filename = str(file, 'filename');
    if (filename !== null && /\.test\.tsx?$/.test(filename)) return filename;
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

type SuccessfulRun = {
  readonly id: number;
  readonly createdAt: string;
};

function successfulRun(
  run: unknown,
  currentRunId: string,
  measuredAt: string
): SuccessfulRun | null {
  if (!isRecord(run) || run['conclusion'] !== 'success') return null;
  const id = num(run, 'id');
  const createdAt = str(run, 'created_at');
  if (id === null || !createdAt || String(id) === currentRunId) return null;
  return createdAt <= measuredAt ? { id, createdAt } : null;
}

function successfulRunsOn(
  repository: string,
  sha: string,
  currentRunId: string,
  measuredAt: string
): readonly SuccessfulRun[] {
  const parsed = ghJson([
    'api',
    `repos/${repository}/actions/runs?head_sha=${sha}&per_page=20`,
  ]);
  if (!isRecord(parsed) || !Array.isArray(parsed['workflow_runs'])) return [];
  return parsed['workflow_runs']
    .flatMap((run) => {
      const ok = successfulRun(run, currentRunId, measuredAt);
      return ok === null ? [] : [ok];
    })
    .sort((a, b) =>
      a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0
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
    if (red.ok) return null;
    const green = runRegression(greenDir, path);
    if (!green.ok || !(red.at < green.at)) return null;
    return { red, green };
  } finally {
    git(['worktree', 'remove', '--force', redDir]);
    git(['worktree', 'remove', '--force', greenDir]);
    git(['worktree', 'prune']);
  }
}

type RepairEvidence = {
  readonly parent: string;
  readonly repairSha: string;
  readonly path: string;
  readonly name: string;
  readonly digest: string;
  readonly since: string;
  readonly verification: SuccessfulRun;
  readonly deployment: SuccessfulRun;
};

function repairBase(
  repairSha: string
): { parent: string; repairSha: string } | null {
  if (!/^[0-9a-f]{40}$/.test(repairSha)) return null;
  if (git(['merge-base', '--is-ancestor', repairSha, 'HEAD']) === null)
    return null;
  const parent = git(['rev-parse', '--verify', `${repairSha}^1`])?.trim();
  if (!parent || !/^[0-9a-f]{40}$/.test(parent)) return null;
  return { parent, repairSha };
}

function repairTest(
  repository: string,
  prNumber: number,
  repairSha: string
): { path: string; name: string; digest: string } | null {
  const path = firstTestFile(repository, prNumber);
  if (!path) return null;
  const name = testNameAt(repairSha, path);
  if (!name) return null;
  const testSource = git(['show', `${repairSha}:${path}`]);
  if (!testSource) return null;
  return {
    path,
    name,
    digest: createHash('sha256').update(testSource).digest('hex'),
  };
}

function repairEvidence(input: {
  repository: string;
  issue: OpenIssue;
  pr: { number: number; mergeCommitSha: string; mergedAt: string };
  measuredAt: string;
  currentRunId: string;
}): RepairEvidence | null {
  const { repository, issue, pr, measuredAt, currentRunId } = input;
  const base = repairBase(pr.mergeCommitSha);
  if (!base) return null;
  const test = repairTest(repository, pr.number, base.repairSha);
  if (!test) return null;
  const since = issue.body.match(/<!-- slo-failure-since:(\S+) -->/)?.[1];
  if (!since) return null;
  const runs = successfulRunsOn(
    repository,
    base.repairSha,
    currentRunId,
    measuredAt
  );
  if (runs.length === 0) return null;
  const verification = runs[0];
  const deployment = runs[runs.length - 1];
  if (!verification || !deployment) return null;
  return {
    parent: base.parent,
    repairSha: base.repairSha,
    path: test.path,
    name: test.name,
    digest: test.digest,
    since,
    verification,
    deployment,
  };
}

function verifyRepair(input: {
  repository: string;
  issue: OpenIssue;
  pr: { number: number; mergeCommitSha: string; mergedAt: string };
  measuredAt: string;
  currentRunId: string;
}) {
  const evidence = repairEvidence(input);
  if (!evidence) return null;
  const id = sloIssueId(input.issue.body);
  if (!id) return null;
  const testSource = git(['show', `${evidence.repairSha}:${evidence.path}`]);
  if (!testSource) return null;
  const redGreen = runRedGreen(
    evidence.parent,
    evidence.repairSha,
    evidence.path,
    testSource
  );
  if (!redGreen) return null;
  return {
    issue: input.issue.number,
    id,
    since: evidence.since,
    openedAt: input.issue.openedAt,
    updatedAt: input.issue.updatedAt,
    failedSha: evidence.parent,
    repairSha: evidence.repairSha,
    red: {
      path: evidence.path,
      digest: evidence.digest,
      name: evidence.name,
      sha: evidence.parent,
      result: 'assertion-failure',
      at: redGreen.red.at,
    },
    green: {
      path: evidence.path,
      digest: evidence.digest,
      name: evidence.name,
      sha: evidence.repairSha,
      result: 'success',
      at: redGreen.green.at,
    },
    verification: {
      sha: evidence.repairSha,
      result: 'success',
      at: evidence.verification.createdAt,
      run: String(evidence.verification.id),
    },
    deployment: {
      sha: evidence.repairSha,
      result: 'success',
      at: evidence.deployment.createdAt,
    },
  };
}

function readWorkItems(dir: string): {
  bytes: Buffer;
  document: WorkItemsDocument;
} {
  const workItemsPath = resolve(dir, 'work-items.json');
  if (!existsSync(workItemsPath))
    throw new Error(
      'No work items were written, so no repair receipt can be signed'
    );
  const bytes = readFileSync(workItemsPath);
  const parsed: unknown = JSON.parse(bytes.toString('utf8'));
  if (!isWorkItemsDocument(parsed))
    throw new Error('work-items.json is not a valid document');
  return { bytes, document: parsed };
}

function collectRepairs(input: {
  repository: string;
  runId: string;
  measuredAt: string;
  failingIds: ReadonlySet<string>;
}): readonly unknown[] {
  const repairs: unknown[] = [];
  for (const issue of listOpenIssues(input.repository).slice(0, MAX_REPAIRS)) {
    const id = sloIssueId(issue.body);
    if (id === null || input.failingIds.has(id)) continue;
    const pr = mergedRepairPr(input.repository, issue);
    if (pr === null) continue;
    const repair = verifyRepair({
      repository: input.repository,
      issue,
      pr,
      measuredAt: input.measuredAt,
      currentRunId: input.runId,
    });
    if (repair) repairs.push(repair);
  }
  return repairs;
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
  const dir = resolve(REPO_ROOT, argValue('--dir', '.cache/health-alerts'));
  const out = resolve(
    REPO_ROOT,
    argValue('--out', '.cache/health-alerts/receipt.json')
  );
  const { bytes, document } = readWorkItems(dir);
  const repairs = collectRepairs({
    repository,
    runId,
    measuredAt: document.generatedAt,
    failingIds: new Set(document.items.map((item) => item.id)),
  });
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
    measuredAt: document.generatedAt,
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
  measuredAt: string;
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
    measuredAt,
    bytes,
    out,
    repairs,
  } = input;
  const payload = JSON.stringify({
    purpose: 'slo-repair-v1',
    repository,
    healthRun: `${env['GITHUB_SERVER_URL'] ?? 'https://github.com'}/${repository}/actions/runs/${runId}/attempts/${runAttempt}`,
    measuredAt,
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
