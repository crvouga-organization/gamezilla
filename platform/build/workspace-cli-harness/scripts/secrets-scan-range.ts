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
  return revisionRange(env, git, event === 'pull_request');
}

export function scheduledSecretsRange(
  base: string,
  git: Git = wallGit
): string | null {
  if (git(['rev-parse', '--is-shallow-repository']) !== 'false')
    throw new Error('secrets scan requires full history');
  const head = git(['rev-parse', 'HEAD']);
  if (!head) throw new Error('secrets scan: no HEAD commit');
  if (base === head) return null;
  if (!/^[0-9a-f]{40}$/.test(base) || git(['merge-base', base, head]) !== base)
    return head;
  return `${base}..${head}`;
}

export function countScannedCommits(range: string, git: Git = wallGit): number {
  const count = Number(git(['rev-list', '--count', range]));
  if (!Number.isInteger(count) || count < 1)
    throw new Error(`secrets scan: ${range} holds no commit to scan`);
  return count;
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
