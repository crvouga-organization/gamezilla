// @io-wall-ok network timers
import {
  COMMIT_SHA,
  type CommitRelation,
  parseRelation,
  retryRead,
} from './promotion.ts';
import { ROLLBACK_READ_TIMEOUT_MS } from './release-health.ts';
import { affectsWebDeployment } from './release-inputs.ts';
import { fieldOf } from './wire-shape.ts';

type RetriablePorts = {
  readonly call: (
    method: 'GET' | 'POST' | 'PUT',
    path: string,
    body?: unknown
  ) => Promise<unknown>;
  readonly relation?: (
    liveCommit: string,
    candidate: string
  ) => Promise<CommitRelation>;
  readonly sleep: (ms: number) => Promise<void>;
  readonly remainingMs?: () => number;
};

export function withReadRetries<T extends RetriablePorts>(
  ports: T,
  reserveMs?: number
): T {
  const budget =
    reserveMs === undefined
      ? undefined
      : {
          remainingMs: ports.remainingMs,
          reserveMs: ROLLBACK_READ_TIMEOUT_MS + reserveMs,
        };
  const { relation } = ports;
  return {
    ...ports,
    call: (method, path, body) =>
      method === 'GET'
        ? retryRead(() => ports.call(method, path, body), ports.sleep, budget)
        : ports.call(method, path, body),
    ...(relation
      ? {
          relation: (liveCommit: string, candidate: string) =>
            retryRead(
              () => relation(liveCommit, candidate),
              ports.sleep,
              budget
            ),
        }
      : {}),
  };
}

type WorkflowEnvironment = Readonly<Record<string, string | undefined>>;

function onMain(environment: WorkflowEnvironment, workflow: string): boolean {
  const repository = environment['GITHUB_REPOSITORY'];
  return (
    Boolean(repository) &&
    environment['GITHUB_ACTIONS'] === 'true' &&
    environment['GITHUB_REF'] === 'refs/heads/main' &&
    environment['GITHUB_WORKFLOW_REF'] ===
      `${repository}/.github/workflows/${workflow}@refs/heads/main`
  );
}

export function requireReleaseWorkflow(environment: WorkflowEnvironment): void {
  if (
    !onMain(environment, 'deploy-web.yml') ||
    !['push', 'workflow_dispatch'].includes(
      environment['GITHUB_EVENT_NAME'] ?? ''
    )
  ) {
    throw new Error(
      'Application deployment requires the Deploy Web workflow on main. Run bun deploy.'
    );
  }
}

export function requireRollbackWorkflow(
  environment: WorkflowEnvironment
): void {
  if (
    !onMain(environment, 'repair-rollback.yml') ||
    environment['GITHUB_EVENT_NAME'] !== 'workflow_dispatch'
  ) {
    throw new Error(
      'Manual rollback requires the Repair Rollback workflow on main. Run bun deploy --rollback.'
    );
  }
}

export function sendReleaseRequest(url: string, init: RequestInit) {
  return fetch(url, { ...init, redirect: 'error' });
}

export async function acceptProbeStatus(response: Response): Promise<boolean> {
  if (response.status === 200) return true;
  await response.body?.cancel();
  return false;
}

export async function readTimedProbe(
  response: Response,
  timing: {
    readonly startedAtMs: number;
    readonly now: () => number;
    readonly timeoutMs: number;
  }
) {
  const body: unknown = await response.json();
  return {
    body,
    timing: {
      startedAtMs: timing.startedAtMs,
      finishedAtMs: timing.now(),
      timeoutMs: timing.timeoutMs,
    },
  };
}

export function currentWebSource(comparison: unknown) {
  const status = parseRelation(fieldOf(comparison, 'status'));
  if (status === 'identical') return true;
  if (status !== 'ahead') return false;
  const files = fieldOf(comparison, 'files');
  if (!Array.isArray(files) || files.length >= 300) return false;
  return files.every((file) => {
    const path = fieldOf(file, 'filename');
    const previous = fieldOf(file, 'previous_filename');
    return (
      typeof path === 'string' &&
      !affectsWebDeployment(path) &&
      (previous === undefined ||
        (typeof previous === 'string' && !affectsWebDeployment(previous)))
    );
  });
}

export function githubRelation(
  repository: string,
  token: string
): (liveCommit: string, candidate: string) => Promise<CommitRelation> {
  return async (liveCommit, candidate) =>
    parseRelation(
      fieldOf(
        await compareGithub(repository, token, liveCommit, candidate),
        'status'
      )
    );
}

export async function compareGithub(
  repository: string,
  token: string,
  liveCommit: string,
  candidate: string
): Promise<unknown> {
  const response = await sendReleaseRequest(
    `https://api.github.com/repos/${repository}/compare/${liveCommit}...${candidate}`,
    {
      headers: {
        authorization: `Bearer ${token}`,
        accept: 'application/vnd.github+json',
      },
      signal: AbortSignal.timeout(5_000),
    }
  );
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`GitHub compare answered ${String(response.status)}`);
  }
  return response.json();
}

export async function releaseFile(
  repository: string,
  token: string,
  commit: string,
  file: 'apps/stack/wrangler.toml' | 'apps/api/contract-manifest.json'
) {
  if (!COMMIT_SHA.test(commit)) throw new Error('Missing release commit');
  const response = await sendReleaseRequest(
    `https://api.github.com/repos/${repository}/contents/${file}?ref=${commit}`,
    {
      headers: {
        authorization: 'Bearer ' + token,
        accept: 'application/vnd.github.raw+json',
      },
      signal: AbortSignal.timeout(8000),
    }
  );
  if (!response.ok) throw new Error('Unavailable release file ' + file);
  return response;
}
