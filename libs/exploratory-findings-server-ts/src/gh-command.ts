// @io-wall-ok process timers
import { spawnSync } from 'node:child_process';
import type { GitHubAccess } from './github-issue-tracker';

const MAX_OUTPUT = 128 * 1_048_576;
const TIMEOUT_MS = 60_000;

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
