// @io-wall-ok process timers
import { spawnSync } from 'node:child_process';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';

export type GhResult = {
  readonly ok: boolean;
  readonly stdout: string;
  readonly stderr: string;
};

export type GitHubAccess = {
  readonly repository: string;
  readonly gh: (args: readonly string[], input?: string) => Promise<GhResult>;
  readonly pause: (ms: number) => Promise<void>;
};

const READ_PAUSES_MS = [2_000, 8_000] as const;
const MAX_OUTPUT = 128 * 1_048_576;
const TIMEOUT_MS = 60_000;

export class GitHubRateLimited extends Error {
  constructor(detail: string) {
    assert.nonEmptyString(detail, 'a rate limit error quotes GitHub');
    super(`GitHub refused more requests for now: ${detail}`);
    this.name = 'GitHubRateLimited';
  }
}

function failure(result: GhResult): Error {
  const detail = result.stderr.trim().slice(0, 500) || 'no error text';
  return /rate limit|HTTP 429/i.test(detail)
    ? new GitHubRateLimited(detail)
    : new Error(`GitHub request failed: ${detail}`);
}

export async function repeatedly(
  { gh, pause }: GitHubAccess,
  args: readonly string[]
): Promise<string> {
  for (const pauseMs of READ_PAUSES_MS) {
    const result = await gh(args);
    if (result.ok) return result.stdout;
    const error = failure(result);
    if (error instanceof GitHubRateLimited) throw error;
    await pause(pauseMs);
  }
  const last = await gh(args);
  if (!last.ok) throw failure(last);
  return last.stdout;
}

export async function readGitHub(
  access: GitHubAccess,
  args: readonly string[]
): Promise<unknown> {
  return JSON.parse(await repeatedly(access, ['api', ...args]));
}

export async function writeGitHub(
  { gh }: GitHubAccess,
  method: 'POST' | 'PATCH',
  path: string,
  body: Readonly<Record<string, unknown>>
): Promise<unknown> {
  const result = await gh(
    ['api', '--method', method, path, '--input', '-'],
    JSON.stringify(body)
  );
  if (!result.ok) throw failure(result);
  return JSON.parse(result.stdout);
}

export function workflowRunUrl(
  env: Readonly<Record<string, string | undefined>>
): string | null {
  const server = env['GITHUB_SERVER_URL'];
  const repository = env['GITHUB_REPOSITORY'];
  const run = env['GITHUB_RUN_ID'];
  return server === undefined || repository === undefined || run === undefined
    ? null
    : `${server}/${repository}/actions/runs/${run}`;
}

export function ghAccess(repository: string): GitHubAccess {
  return {
    repository,
    gh: async (args, input) => {
      const run = spawnSync('gh', args, {
        encoding: 'utf8',
        input: input ?? '',
        maxBuffer: MAX_OUTPUT,
        timeout: TIMEOUT_MS,
      });
      return {
        ok: run.error === undefined && run.status === 0,
        stdout: run.stdout ?? '',
        stderr: run.error?.message ?? run.stderr ?? '',
      };
    },
    pause: (ms) =>
      new Promise((resolve) => {
        setTimeout(resolve, ms);
      }),
  };
}
