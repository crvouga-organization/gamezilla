// @io-wall-ok network timers
import { type CommitRelation, parseRelation, retryRead } from './promotion.ts';
import {
  PROMOTION_SMOKE_POLICY,
  ROLLBACK_BUDGET_SECONDS,
  ROLLBACK_READ_TIMEOUT_MS,
  smokeWorstCaseSeconds,
} from './release-health.ts';
import { fieldOf } from './wire-shape.ts';

export function postSwitchReserveMs(): number {
  return (
    1000 *
    (smokeWorstCaseSeconds(PROMOTION_SMOKE_POLICY) + ROLLBACK_BUDGET_SECONDS)
  );
}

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

export function requireReleaseWorkflow(
  environment: Readonly<Record<string, string | undefined>>
): void {
  const repository = environment['GITHUB_REPOSITORY'];
  const expected = `${repository}/.github/workflows/deploy.yml@refs/heads/main`;
  if (
    !repository ||
    environment['GITHUB_ACTIONS'] !== 'true' ||
    environment['GITHUB_REF'] !== 'refs/heads/main' ||
    environment['GITHUB_WORKFLOW_REF'] !== expected ||
    !['push', 'workflow_dispatch'].includes(
      environment['GITHUB_EVENT_NAME'] ?? ''
    )
  ) {
    throw new Error(
      'Application releases and rollbacks must use the Release workflow on main. Run bun deploy or dispatch deploy.yml with rollback=true.'
    );
  }
}

export function githubRelation(
  repository: string,
  token: string
): (liveCommit: string, candidate: string) => Promise<CommitRelation> {
  return async (liveCommit, candidate) => {
    const response = await fetch(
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
      throw new Error(`GitHub compare answered ${String(response.status)}`);
    }
    const body: unknown = await response.json();
    return parseRelation(fieldOf(body, 'status'));
  };
}
