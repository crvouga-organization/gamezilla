// @io-wall-ok process environment filesystem
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { launchPinnedBrowser } from '@product/experience-coverage-harness/browser-pool';
import { ensureBundle } from './audit-build';

const harness = resolve(import.meta.dirname, '../../storybook-harness');

export const CHECKS_STORYBOOK = join(harness, '.cache/storybook-checks');

export function launchChecksBrowser() {
  return launchPinnedBrowser(process.env['BUN_CHROME_PATH']);
}

function taskHash(entry: unknown, task: string) {
  if (
    entry &&
    typeof entry === 'object' &&
    'taskId' in entry &&
    entry.taskId === task &&
    'hash' in entry &&
    typeof entry.hash === 'string'
  )
    return entry.hash;
  return undefined;
}

function fingerprint() {
  const task = '@product/storybook-harness#storybook:build';
  const plan: unknown = JSON.parse(
    execFileSync('bunx', ['--no-install', 'turbo', 'run', task, '--dry=json'], {
      cwd: resolve(import.meta.dirname, '../../../..'),
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    })
  );
  if (
    plan &&
    typeof plan === 'object' &&
    'tasks' in plan &&
    Array.isArray(plan.tasks)
  ) {
    for (const entry of plan.tasks) {
      const hash = taskHash(entry, task);
      if (hash)
        return Bun.SHA256.hash(
          readFileSync(import.meta.filename, 'utf8') + hash,
          'hex'
        );
    }
  }
  throw new Error('Missing Storybook input hash');
}

export async function buildChecksStorybook(directory: string): Promise<void> {
  const build = async () => {
    const child = Bun.spawn(
      [
        'bunx',
        '--no-install',
        'storybook',
        'build',
        '-c',
        'storybook',
        '-o',
        directory,
      ],
      {
        cwd: harness,
        env: {
          ...process.env,
          NODE_OPTIONS: '--max-old-space-size=8192',
          STORYBOOK_CHECKS: '1',
          STORYBOOK_DISABLE_TELEMETRY: '1',
        },
        stdout: 'inherit',
        stderr: 'inherit',
      }
    );
    const stop = () => child.kill('SIGTERM');
    const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;
    for (const signal of signals) process.on(signal, stop);
    try {
      const code = await child.exited;
      if (code !== 0)
        throw new Error('Storybook did not build (exit ' + String(code) + ')');
    } finally {
      for (const signal of signals) process.off(signal, stop);
    }
  };
  if (directory !== CHECKS_STORYBOOK) return build();
  await ensureBundle(directory, fingerprint, build);
}
