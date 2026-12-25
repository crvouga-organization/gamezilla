// @io-wall-ok filesystem process environment

import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { findWorkspaceRoot } from '@platform/fs-server/workspaces';
import { isJsonRecord, parseShape } from '../src/wire-shape';
import type { WranglerResult } from '../src/worker-release';

const WRANGLER_BIN = resolve(import.meta.dir, '../node_modules/.bin/wrangler');

function wranglerEnv(accountId: string, env: NodeJS.ProcessEnv) {
  return {
    PATH: env['PATH'],
    HOME: env['HOME'],
    TMPDIR: env['TMPDIR'],
    CI: env['CI'],
    CLOUDFLARE_API_TOKEN: env['CLOUDFLARE_API_TOKEN'],
    CLOUDFLARE_ACCOUNT_ID: accountId,
    WRANGLER_SEND_METRICS: 'false',
  };
}

function readOutput(path: string): WranglerResult['output'] {
  let content = '';
  try {
    content = readFileSync(path, 'utf8');
  } catch {
    return [];
  }
  return content
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .map((line) =>
      parseShape(isJsonRecord, JSON.parse(line), 'wrangler output line')
    );
}

export async function runWrangler(
  accountId: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv = process.env
): Promise<WranglerResult> {
  const cacheDir = resolve(
    findWorkspaceRoot(import.meta.dir),
    '.cache',
    'wrangler'
  );
  mkdirSync(cacheDir, { recursive: true });
  const outputFile = join(cacheDir, `wrangler-output.${process.pid}.ndjson`);
  rmSync(outputFile, { force: true });
  const proc = Bun.spawn([WRANGLER_BIN, ...args], {
    cwd: cacheDir,
    env: {
      ...wranglerEnv(accountId, env),
      WRANGLER_OUTPUT_FILE_PATH: outputFile,
    },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (!args.includes('--json')) process.stdout.write(stdout);
  process.stderr.write(stderr);
  const output = readOutput(outputFile);
  rmSync(outputFile, { force: true });
  return { exitCode, stdout, stderr, output };
}
