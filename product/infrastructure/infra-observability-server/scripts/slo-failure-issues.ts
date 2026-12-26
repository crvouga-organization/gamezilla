#!/usr/bin/env bun
// @io-wall-ok filesystem process environment

import { spawnSync } from 'node:child_process';
import { createHash, createPublicKey, verify } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { posix, resolve } from 'node:path';
import { wallClock } from '@platform/clock-shared/wall';
import type { WorkItem, WorkItemsDocument } from '../src/alert-work-items';
import { isWorkItemsDocument } from '../src/alert-work-items-render';
import {
  FACTORY_READY_LABEL,
  formatSloIssue,
  planSloIssues,
  readSignedRepairs,
  SLO_FAILURE_LABEL,
  type SloIssue,
  type SloIssuePlan,
  type SloRepair,
  type SloRun,
  sloIssueId,
  sloIssueTitle,
} from '../src/slo-failure-issues';

const REPO_ROOT = resolve(import.meta.dir, '../../../..');
const LIST_LIMIT = '200';
const GH_MAX_BUFFER = 256 * 1_048_576;

function printLine(text: string): void {
  process.stdout.write(`${text}\n`);
}

function gh(args: readonly string[], input?: string): string {
  const run = spawnSync('gh', args, {
    encoding: 'utf8',
    input,
    maxBuffer: GH_MAX_BUFFER,
  });
  if (run.error !== undefined || run.status !== 0)
    throw new Error(
      `gh ${args[0] ?? ''} ${args[1] ?? ''} failed: ${run.error?.message ?? run.stderr}`
    );
  return run.stdout.trim();
}

function dirArg(argv: readonly string[]): string {
  const at = argv.indexOf('--dir');
  const given = at === -1 ? undefined : argv[at + 1];
  return resolve(REPO_ROOT, given ?? '.cache/health-alerts');
}

function readDocument(dir: string) {
  const file = resolve(dir, 'work-items.json');
  if (!existsSync(file)) return null;
  const bytes = readFileSync(file);
  const parsed: unknown = JSON.parse(bytes.toString('utf8'));
  return isWorkItemsDocument(parsed)
    ? {
        document: parsed,
        workItemsDigest: createHash('sha256').update(bytes).digest('hex'),
      }
    : null;
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null;
}

function listIssues(repository: string, state: 'open' | 'closed'): SloIssue[] {
  const parsed: unknown = JSON.parse(
    gh([
      'issue',
      'list',
      '--repo',
      repository,
      '--state',
      state,
      '--label',
      SLO_FAILURE_LABEL,
      '--limit',
      LIST_LIMIT,
      '--json',
      'number,body,closedAt,createdAt,updatedAt',
    ]) || '[]'
  );
  if (!Array.isArray(parsed)) return [];
  return parsed.flatMap((entry: unknown) => {
    if (!isRecord(entry)) return [];
    const { number, body, closedAt, createdAt, updatedAt } = entry;
    if (typeof number !== 'number' || typeof body !== 'string') return [];
    return [
      {
        number,
        body,
        ...(typeof createdAt === 'string' ? { openedAt: createdAt } : {}),
        ...(typeof updatedAt === 'string' ? { updatedAt } : {}),
        closedAtMs: typeof closedAt === 'string' ? Date.parse(closedAt) : null,
      },
    ];
  });
}

function ensureIssueLabels(repository: string): void {
  gh([
    'label',
    'create',
    SLO_FAILURE_LABEL,
    '--repo',
    repository,
    '--color',
    'b60205',
    '--description',
    'An objective is failing in production; the factory repairs it',
    '--force',
  ]);
  gh([
    'label',
    'create',
    FACTORY_READY_LABEL,
    '--repo',
    repository,
    '--color',
    '0e8a16',
    '--description',
    'Triaged and ready for autonomous factory execution',
    '--force',
  ]);
}

type Target = {
  readonly repository: string;
  readonly owner: string;
  readonly run: SloRun;
  readonly receipt: string | undefined;
  readonly publicKey: string | undefined;
  readonly confirmedRecovery: boolean;
  readonly document: WorkItemsDocument;
  readonly workItemsDigest: string;
};

function bodyOf(
  target: Target,
  item: WorkItem,
  previous: string | null
): string {
  return formatSloIssue({
    item,
    run: target.run,
    previous,
    generatedAt: target.document.generatedAt,
  });
}

function openIssue(target: Target, item: WorkItem): void {
  gh(
    [
      'issue',
      'create',
      '--repo',
      target.repository,
      '--title',
      sloIssueTitle(item),
      '--label',
      SLO_FAILURE_LABEL,
      '--label',
      FACTORY_READY_LABEL,
      ...(target.owner === '' ? [] : ['--assignee', target.owner]),
      '--body-file',
      '-',
    ],
    bodyOf(target, item, null)
  );
}

function refreshIssue(target: Target, issue: SloIssue, item: WorkItem): void {
  gh(
    [
      'issue',
      'edit',
      String(issue.number),
      '--repo',
      target.repository,
      '--body-file',
      '-',
    ],
    bodyOf(target, item, issue.body)
  );
}

function commitObject(args: readonly string[]): Buffer | null {
  const git = spawnSync('git', args, {
    cwd: REPO_ROOT,
    maxBuffer: 524288,
    timeout: 5000,
    env: {
      ...process.env,
      GIT_NO_LAZY_FETCH: '1',
      GIT_NO_REPLACE_OBJECTS: '1',
    },
  });
  return git.status === 0 && !git.error ? git.stdout : null;
}

function committedWorkspaceGlobs(sha: string): readonly Bun.Glob[] {
  const file = commitObject(['cat-file', 'blob', `${sha}:package.json`]);
  if (file === null) return [];
  const root: unknown = JSON.parse(file.toString());
  const globs = isRecord(root) ? root['workspaces'] : undefined;
  if (!Array.isArray(globs) || !globs.every((glob) => typeof glob === 'string'))
    return [];
  return globs.map((glob) => new Bun.Glob(glob));
}

function hasCommittedManifest(sha: string, directory: string): boolean {
  const file = commitObject([
    'cat-file',
    'blob',
    `${sha}:${directory}/package.json`,
  ]);
  if (file === null) return false;
  const manifest: unknown = JSON.parse(file.toString());
  return isRecord(manifest) && typeof manifest['name'] === 'string';
}

function commitOwnsTest(sha: string, globs: readonly Bun.Glob[], path: string) {
  let directory = posix.dirname(path);
  for (let depth = 0; depth < path.length; depth++) {
    if (directory === '.') break;
    if (
      globs.some((glob) => glob.match(directory)) &&
      hasCommittedManifest(sha, directory)
    )
      return true;
    directory = posix.dirname(directory);
  }
  return false;
}

function verifiedPayload(report: string, publicKey: string): unknown {
  const envelope: unknown = JSON.parse(report);
  if (!isRecord(envelope)) return null;
  const { payload, signature } = envelope;
  if (typeof payload !== 'string' || typeof signature !== 'string') return null;
  const key = createPublicKey({
    key: Buffer.from(publicKey, 'base64'),
    format: 'der',
    type: 'spki',
  });
  const bytes = Buffer.from(signature, 'base64');
  if (
    key.asymmetricKeyType !== 'ed25519' ||
    bytes.toString('base64') !== signature ||
    !verify(null, Buffer.from(payload), key, bytes)
  )
    return null;
  const data: unknown = JSON.parse(payload);
  return data;
}

function repairsFor(target: Target): readonly SloRepair[] {
  if (!target.confirmedRecovery || !target.receipt || !target.publicKey)
    return [];
  const { run } = target;
  if (
    !/^[0-9a-f]{40}$/.test(run.sha) ||
    !/\/runs\/[1-9]\d*\/attempts\/[1-9]\d*$/.test(run.url)
  )
    return [];
  try {
    const payload = verifiedPayload(target.receipt, target.publicKey);
    if (!payload) return [];
    const globs = committedWorkspaceGlobs(run.sha);
    return readSignedRepairs(payload, {
      run,
      repository: target.repository,
      measuredAt: target.document.generatedAt,
      workItemsDigest: target.workItemsDigest,
      commitTime(sha) {
        const text = commitObject(['show', '-s', '--format=%ct', sha])
          ?.toString()
          .trim();
        return text === undefined ? Number.NaN : Number(text) * 1000;
      },
      testDigest(path) {
        if (!commitOwnsTest(run.sha, globs, path)) return null;
        const file = commitObject(['cat-file', 'blob', `${run.sha}:${path}`]);
        return file ? createHash('sha256').update(file).digest('hex') : null;
      },
    });
  } catch {
    printLine(
      '::warning title=SLO issues::Unable to verify repair receipts. Recovered issues remain open.'
    );
    return [];
  }
}

function stillOpen(target: Target, issue: SloIssue): boolean {
  const fresh: unknown = JSON.parse(
    gh([
      'issue',
      'view',
      String(issue.number),
      '--repo',
      target.repository,
      '--json',
      'state,body,updatedAt',
    ])
  );
  return (
    isRecord(fresh) &&
    fresh['state'] === 'OPEN' &&
    fresh['body'] === issue.body &&
    fresh['updatedAt'] === issue.updatedAt
  );
}

function closeIssue(
  target: Target,
  { issue, repair, expiresAtMs }: SloIssuePlan['close'][number]
): void {
  if (!stillOpen(target, issue) || !(wallClock.now() <= expiresAtMs))
    throw new Error(
      'SLO issue changed or evidence expired after repair verification. Holding closure.'
    );
  const verifyUrl = target.run.url.replace(
    /runs\/\d+\/attempts\/\d+$/,
    `runs/${repair.verificationRun}`
  );
  gh([
    'issue',
    'close',
    String(issue.number),
    '--repo',
    target.repository,
    '--reason',
    'completed',
    '--comment',
    `Health found \`${sloIssueId(issue.body) ?? 'this objective'}\` met again in ${target.run.url}. Regression \`${repair.regression}\` (SHA-256 \`${repair.digest}\`) failed on \`${repair.failedSha}\` and passed on deployed repair \`${repair.repairSha}\`. Verification ${verifyUrl}`,
  ]);
}

function sync(target: Target): void {
  const { repository } = target;
  const plan = planSloIssues({
    confirmedRecovery: target.confirmedRecovery,
    repairs: repairsFor(target),
    document: target.document,
    open: listIssues(repository, 'open'),
    closed: listIssues(repository, 'closed'),
    nowMs: wallClock.now(),
  });
  for (const closure of plan.close) closeIssue(target, closure);
  if (plan.create.length > 0) ensureIssueLabels(repository);
  for (const item of plan.create) openIssue(target, item);
  for (const { issue, item } of plan.update) refreshIssue(target, issue, item);
  for (const issue of plan.held)
    printLine(
      `::warning title=SLO issues::Issue #${String(issue.number)} recovered but lacks a unique verified repair receipt. Holding closure.`
    );
  for (const item of plan.recentlyResolved)
    printLine(
      `slo issues: ${item.id} is failing, but its issue closed recently; not queued again yet`
    );
  for (const item of plan.overflow)
    printLine(
      `::warning title=SLO issues::${item.id} is failing but the open SLO issue cap is reached; see the Health work items`
    );
  printLine(
    `slo issues: ${plan.create.length} opened, ${plan.update.length} updated, ${plan.close.length} closed, ${plan.recentlyResolved.length + plan.held.length} held, ${plan.overflow.length} over the cap`
  );
}

function main(env: NodeJS.ProcessEnv): void {
  const reading = readDocument(dirArg(process.argv.slice(2)));
  if (reading === null) {
    throw new Error(
      'No work items were written, so SLO issues could not be synced'
    );
  }
  const { document, workItemsDigest } = reading;
  if (document.environments.length === 0) {
    throw new Error(
      'Health measured no environment, so SLO issues could not be synced'
    );
  }
  const repository = env['GITHUB_REPOSITORY'] ?? '';
  if (repository === '') throw new Error('GITHUB_REPOSITORY is not set');
  sync({
    repository,
    workItemsDigest,
    receipt: env['SLO_REPAIR_RECEIPT'],
    publicKey: env['SLO_REPAIR_PUBLIC_KEY'],
    confirmedRecovery: env['SLO_RECOVERY_CONFIRMED'] === 'true',
    owner: env['CI_TRIAGE_OWNER'] ?? '',
    run: {
      url: `${env['GITHUB_SERVER_URL'] ?? 'https://github.com'}/${repository}/actions/runs/${env['GITHUB_RUN_ID'] ?? ''}/attempts/${env['GITHUB_RUN_ATTEMPT'] ?? ''}`,
      sha: env['GITHUB_SHA'] ?? '',
    },
    document,
  });
}

try {
  main(process.env);
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  printLine(`::error title=SLO issues::${message}`);
  process.exitCode = 1;
}
