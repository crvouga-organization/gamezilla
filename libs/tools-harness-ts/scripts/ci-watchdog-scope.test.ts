import { describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@pkgs/fs-server-ts/remove-tree';
import type { RunSnapshot } from './ci-watchdog';

function run(overrides: Partial<RunSnapshot>): RunSnapshot {
  return {
    id: 1,
    event: 'pull_request',
    headBranch: 'main',
    path: '.github/workflows/verify-pr.yml',
    displayTitle: 'Verify PR · pr #1',
    status: 'queued',
    createdAt: '2026-12-01T10:00:00Z',
    url: 'https://example.test/runs/1',
    ...overrides,
  };
}

describe('workflow scope', () => {
  test.each([
    [
      'pull_request',
      'main',
      '.github/workflows/pr-only-watchdog-regression.yml',
      0,
    ],
    [
      'pull_request',
      'main',
      '.github/workflows/deploy.yml@refs/heads/feature',
      1,
    ],
    ['push', 'main', '.github/workflows/pr-only-watchdog-regression.yml', 1],
    [
      'push',
      't3/trial',
      '.github/workflows/pr-only-watchdog-regression.yml',
      0,
    ],
    ['push', 't3/trial', '.github/workflows/deploy.yml', 1],
  ])(
    'checks an unbudgeted %s run on %s of %s',
    (event, headBranch, path, status) => {
      const dir = mkdtempSync(join(tmpdir(), 'watchdog-workflows-'));
      try {
        const payload = JSON.stringify(
          run({ event, headBranch, path, status: 'queued' })
        );
        writeFileSync(
          join(dir, 'gh'),
          `#!/bin/sh\ncase "$*" in *status=queued*) echo '${payload}';; esac\n`,
          { mode: 0o755 }
        );
        const result = spawnSync(
          'bun',
          [join(import.meta.dirname, 'ci-watchdog-cli.ts')],
          {
            env: {
              ...process.env,
              PATH: `${dir}:${process.env['PATH']}`,
              GITHUB_REPOSITORY: 'o/r',
            },
          }
        );
        expect(result.status).toBe(status);
        expect(result.stdout.toString().includes('has no CI stage')).toBe(
          status === 1
        );
      } finally {
        removeTree(dir);
      }
    }
  );
});
