import { spawnSync } from 'node:child_process';
import { copyFile, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { findWorkspaceRoot } from '@platform/fs-server/workspaces';
import type {
  PreparationPolicy,
  ReleasePolicy,
} from '@product/app-shell-server/environment-release';

const ROOT = findWorkspaceRoot(import.meta.dir);

export async function readPreparationPolicy(): Promise<PreparationPolicy> {
  const fixture = await mkdtemp(join(tmpdir(), 'workspace-prepare-'));
  try {
    const workspace = join(
      ROOT,
      'platform/build/workspace-cli-harness/workspace'
    );
    for (const script of ['prepare.sh', 'setup.sh'])
      await copyFile(join(workspace, script), join(fixture, script));
    await writeFile(join(fixture, 'lib.sh'), '');
    await writeFile(join(fixture, 'install.sh'), '');
    await writeFile(
      join(fixture, 'system.sh'),
      'workspace_system() { echo installation-failed >&2; return 1; }'
    );
    const result = spawnSync('bash', ['prepare.sh'], {
      cwd: fixture,
      encoding: 'utf8',
      timeout: 5000,
    });
    if (result.error) throw result.error;
    if (!result.stderr.includes('installation-failed'))
      throw new Error('Did not exercise failed system setup');
    return {
      preparationFailureIsTold:
        result.stderr.includes('!!! mise install failed') &&
        result.stderr.includes('!!! environment preparation is incomplete'),
      preparationFailureStillOpens:
        result.status === 0 &&
        result.stdout.includes('==> workspace may be opened'),
    };
  } finally {
    removeTree(fixture);
  }
}

type Concurrency =
  | string
  | {
      readonly group?: string | undefined;
      readonly 'cancel-in-progress'?: boolean | string | undefined;
    };
type Job = {
  readonly name?: string | undefined;
  readonly if?: string | undefined;
  readonly concurrency?: Concurrency | undefined;
};
type Workflow = {
  readonly on: Record<string, unknown>;
  readonly jobs: Record<string, Job>;
  readonly concurrency?: Concurrency | undefined;
};

const MAIN = 'refs/heads/main';
const RECOVERY_JOB = 'release-recover';

function isReleaseJob(id: string): boolean {
  return id.startsWith('release-');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function textOf(value: unknown, where: string): string | undefined {
  if (value === undefined || typeof value === 'string') return value;
  throw new Error(`${where} is not text`);
}

function concurrencyOf(value: unknown, where: string): Concurrency | undefined {
  if (value === undefined || typeof value === 'string') return value;
  if (!isRecord(value)) throw new Error(`${where} has no readable concurrency`);
  const cancel = value['cancel-in-progress'];
  return {
    group: textOf(value['group'], where),
    'cancel-in-progress':
      typeof cancel === 'boolean' || typeof cancel === 'string'
        ? cancel
        : undefined,
  };
}

function jobOf(value: unknown, where: string): Job {
  if (!isRecord(value)) throw new Error(`${where} is not a job`);
  return {
    name: textOf(value['name'], where),
    if: textOf(value['if'], where),
    concurrency: concurrencyOf(value['concurrency'], where),
  };
}

function workflowOf(value: unknown, file: string): Workflow {
  if (!isRecord(value)) throw new Error(`${file} is not a workflow`);
  const events = value['on'];
  const jobs = value['jobs'];
  if (!isRecord(events) || !isRecord(jobs))
    throw new Error(`${file} has no events or jobs`);
  return {
    on: events,
    jobs: Object.fromEntries(
      Object.entries(jobs).map(([id, job]) => [
        id,
        jobOf(job, `${file} job ${id}`),
      ])
    ),
    concurrency: concurrencyOf(value['concurrency'], file),
  };
}

function keepsActiveRun(owner: {
  readonly concurrency?: Concurrency | undefined;
}): boolean {
  const setting = owner.concurrency;
  return (
    typeof setting !== 'object' ||
    (setting['cancel-in-progress'] ?? false) === false
  );
}

function group(owner: {
  readonly concurrency?: Concurrency | undefined;
}): string {
  const setting = owner.concurrency;
  return (typeof setting === 'object' ? setting.group : setting) ?? '';
}

async function workflow(file: string): Promise<Workflow> {
  const text = await Bun.file(`${ROOT}/.github/workflows/${file}`).text();
  return workflowOf(Bun.YAML.parse(text), file);
}

function activeReleaseIsProtected(deploy: Workflow): boolean {
  const releaseJobs = Object.entries(deploy.jobs).filter(([id]) =>
    isReleaseJob(id)
  );
  return (
    releaseJobs.length > 0 &&
    releaseJobs.every(
      ([, job]) =>
        typeof job.concurrency === 'object' &&
        job.concurrency['cancel-in-progress'] === false
    )
  );
}

function releaseChecksAreIndependent(deploy: Workflow): boolean {
  return (
    activeReleaseIsProtected(deploy) &&
    Object.values(deploy.jobs).every(keepsActiveRun)
  );
}

function startedReleaseCanUndo(deploy: Workflow): boolean {
  return (
    activeReleaseIsProtected(deploy) &&
    Object.entries(deploy.jobs).every(([id, job]) =>
      isReleaseJob(id)
        ? id === RECOVERY_JOB ||
          !/\b(cancelled|failure|always)\(\)/.test(job.if ?? '')
        : (job.if?.includes('inputs.rollback') ?? false)
    )
  );
}

function runPolicy(workflow: Workflow, id: string) {
  const job = workflow.jobs[id];
  if (!job || !group(job)) throw new Error('Missing concurrency for ' + id);
  return { group: group(job), cancel: !keepsActiveRun(job) };
}
function pushBranches(deploy: Workflow): readonly unknown[] | undefined {
  const push = deploy.on['push'];
  if (!isRecord(push)) return undefined;
  const branches: unknown = push['branches'];
  return Array.isArray(branches) ? branches : undefined;
}

function shipsOnlyMain(deploy: Workflow): boolean {
  const branches = pushBranches(deploy);
  return (
    Object.keys(deploy.on).every(
      (event) => event === 'push' || event === 'workflow_dispatch'
    ) &&
    branches?.length === 1 &&
    branches[0] === 'main' &&
    Object.values(deploy.jobs).every(
      (job) => job.if?.includes(`github.ref == '${MAIN}'`) ?? false
    )
  );
}

export async function releaseShipsOnlyMain(): Promise<boolean> {
  return shipsOnlyMain(await workflow('deploy.yml'));
}

export async function readReleasePolicy(): Promise<ReleasePolicy> {
  const deploy = await workflow('deploy.yml');
  return {
    build: runPolicy(deploy, 'release-build'),
    promotion: runPolicy(deploy, 'release-promote'),
    releaseCheckIsNotReplaced: releaseChecksAreIndependent(deploy),
    underwayIsNotCancelled: activeReleaseIsProtected(deploy),
    noUndoOfStartedRelease: startedReleaseCanUndo(deploy),
  };
}
