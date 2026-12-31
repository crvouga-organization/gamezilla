// @io-wall-ok process
import { execFileSync } from 'node:child_process';

export const SECRETS_RANGE_ENV = 'VERIFY_SECRETS_RANGE';

const DEFAULT_BASE_REF = 'origin/main';

type Git = (args: readonly string[]) => string | undefined;

function refOverride(value: string | undefined): string | undefined {
  const trimmed = value?.trim() ?? '';
  return trimmed === '' ? undefined : trimmed;
}

export function secretsScanRange(
  env: NodeJS.ProcessEnv,
  git: Git = wallGit
): string {
  const event = env['GH_EVENT'] ?? env['GITHUB_EVENT_NAME'];
  return event === 'merge_group'
    ? mergeGroupRange(env, git)
    : revisionRange(env, git, event === 'pull_request');
}

export function countScannedCommits(range: string, git: Git = wallGit): number {
  const count = Number(git(['rev-list', '--count', range]));
  if (!Number.isInteger(count) || count < 1)
    throw new Error(`secrets scan: ${range} holds no commit to scan`);
  return count;
}

function mergeGroupRange(env: NodeJS.ProcessEnv, git: Git): string {
  const base = env['PR_BASE'] ?? '';
  const head = env['PR_HEAD'] ?? '';
  if (
    !/^[0-9a-f]{40}$/.test(base) ||
    !/^[0-9a-f]{40}$/.test(head) ||
    head !== env['GITHUB_SHA'] ||
    head === base ||
    git(['merge-base', base, head]) !== base
  )
    throw new Error('Missing or inconsistent merge group range');
  return `${base}..${head}`;
}

function revisionRange(
  env: NodeJS.ProcessEnv,
  git: Git,
  isPullRequest: boolean
): string {
  const prHead = isPullRequest ? refOverride(env['PR_HEAD']) : undefined;
  const prBase = isPullRequest ? refOverride(env['PR_BASE']) : undefined;
  const head = prHead ?? git(['rev-parse', 'HEAD']);
  if (head === undefined) throw new Error('secrets scan: no HEAD commit');
  const base = git(['merge-base', prBase ?? DEFAULT_BASE_REF, head]);
  if (base === undefined || base === head) return `${head}~1..${head}`;
  return `${base}..${head}`;
}

function wallGit(args: readonly string[]): string | undefined {
  try {
    const out = execFileSync('git', [...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return out === '' ? undefined : out;
  } catch {
    return undefined;
  }
}
