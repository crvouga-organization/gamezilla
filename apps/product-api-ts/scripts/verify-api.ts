#!/usr/bin/env bun
// @io-wall-ok clock timers network filesystem process environment platform

import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { closeSync, existsSync, openSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const DEFAULT_LOCAL_PREVIEW_API_ORIGIN = 'http://localhost:8788';

const REPO_ROOT = join(import.meta.dirname, '../../..');
const HEALTH_URL = `${DEFAULT_LOCAL_PREVIEW_API_ORIGIN}/api/health`;
const API_LOG_PATH = join(REPO_ROOT, '.verify-api.log');
const DEFAULT_WAIT_MS = 240_000;
const POLL_MS = 500;

async function probeApiHealth(): Promise<boolean> {
  try {
    const response = await fetch(HEALTH_URL, {
      redirect: 'manual',
      signal: AbortSignal.timeout(2000),
    });
    if (response.status !== 200) {
      await response.body?.cancel();
      return false;
    }
    const body: unknown = await response.json();
    return (
      typeof body === 'object' &&
      body !== null &&
      'status' in body &&
      body.status === 'ok'
    );
  } catch {
    return false;
  }
}

function runIntegrationTests() {
  return ownGroup(
    spawn(
      'bun',
      ['run', '--filter', '@apps/product-api-ts', 'test:integration'],
      { cwd: REPO_ROOT, stdio: 'inherit', env: process.env, detached: true }
    )
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function readApiLogTail(maxLines = 200): string {
  if (!existsSync(API_LOG_PATH)) return '';
  try {
    const text = readFileSync(API_LOG_PATH, { encoding: 'utf8' });
    const lines = text.split('\n');
    return lines.slice(-maxLines).join('\n').trimEnd();
  } catch {
    return '';
  }
}

function formatApiLog(): string {
  const tail = readApiLogTail();
  return tail.length > 0
    ? `\n--- ${API_LOG_PATH} (last 200 lines) ---\n${tail}`
    : `\n(API log empty or missing: ${API_LOG_PATH})`;
}

async function waitForApiHealth(
  timeoutMs = Number(process.env['API_HEALTH_WAIT_MS'] ?? DEFAULT_WAIT_MS)
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  const maxProbes = Math.ceil(timeoutMs / POLL_MS);
  for (let probe = 0; probe < maxProbes && Date.now() < deadline; probe++) {
    if (await probeApiHealth()) {
      process.stdout.write(`[verify-api] ready ${HEALTH_URL}\n`);
      return;
    }
    await sleep(POLL_MS);
  }
  throw new Error(
    `[verify-api] timed out waiting for ${HEALTH_URL} (${String(timeoutMs)}ms)${formatApiLog()}`
  );
}

function killProcessGroup(pid: number, signal: NodeJS.Signals): void {
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], {
      stdio: 'ignore',
      windowsHide: true,
    });
    return;
  }
  try {
    process.kill(-pid, signal);
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ESRCH'))
      throw error;
  }
}

type OwnedGroup = {
  readonly exited: Promise<number>;
  readonly stop: () => Promise<void>;
};

function ownGroup(child: ChildProcess): OwnedGroup {
  const exited = new Promise<number>((resolve) => {
    child.once('error', () => resolve(1));
    child.once('exit', (code) => resolve(code ?? 1));
  });
  return {
    exited,
    stop: async () => {
      const pid = child.pid;
      if (pid === undefined) return;
      killProcessGroup(pid, 'SIGTERM');
      await Promise.race([exited, sleep(3000)]);
      if (process.platform !== 'win32') killProcessGroup(pid, 'SIGKILL');
    },
  };
}

function startApi() {
  const logFd = openSync(API_LOG_PATH, 'w');
  try {
    return ownGroup(
      spawn(
        process.execPath,
        [join(import.meta.dirname, 'serve-api.ts'), '--verification-group'],
        {
          cwd: join(import.meta.dirname, '..'),
          detached: true,
          stdio: ['ignore', logFd, logFd],
          env: process.env,
        }
      )
    );
  } finally {
    closeSync(logFd);
  }
}

async function waitForApiOrExit(api: {
  readonly exited: Promise<number>;
}): Promise<void> {
  await Promise.race([
    waitForApiHealth(),
    api.exited.then((code) => {
      throw new Error(
        `[verify-api] API exited early (code ${String(code)}); see ${API_LOG_PATH}${formatApiLog()}`
      );
    }),
  ]);
}

function isAborted(signal: AbortSignal): boolean {
  return signal.aborted;
}

export async function verifyApi(
  start: (() => OwnedGroup) | undefined,
  ready: (api: OwnedGroup) => Promise<void>,
  test: () => OwnedGroup,
  signal: AbortSignal
): Promise<number> {
  const cancelled = new Promise<number>((resolve) => {
    signal.addEventListener('abort', () => resolve(1), { once: true });
  });
  if (isAborted(signal)) return 1;
  const api = start?.();
  let tests: OwnedGroup | undefined;
  try {
    if (api) await Promise.race([ready(api), cancelled]);
    if (isAborted(signal)) return 1;
    tests = test();
    const outcomes = [tests.exited, cancelled];
    if (api) outcomes.push(api.exited.then(() => 1));
    return await Promise.race(outcomes);
  } finally {
    await Promise.all([tests?.stop(), api?.stop()]);
  }
}

async function main(): Promise<number> {
  const controller = new AbortController();
  for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const)
    process.once(signal, () => controller.abort());
  const reuse = await probeApiHealth();
  if (!reuse)
    process.stdout.write('[verify-api] API not running — starting…\n');
  return verifyApi(
    reuse ? undefined : startApi,
    waitForApiOrExit,
    runIntegrationTests,
    controller.signal
  );
}

if (import.meta.main) {
  try {
    process.exit(await main());
  } catch (error) {
    process.stderr.write(String(error) + '\n');
    process.exit(1);
  }
}
