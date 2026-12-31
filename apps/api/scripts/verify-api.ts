#!/usr/bin/env bun

// @io-wall-ok filesystem process environment

import { spawn } from 'node:child_process';
import { closeSync, existsSync, openSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { monotonicClock } from '@platform/clock-shared/wall';
import {
  wallSleep,
  wallTimeoutSignal,
} from '@platform/clock-shared/wall-timers';

import { globalHttpFetch } from '@platform/http-client-shared/global';
import { DEFAULT_LOCAL_PREVIEW_API_ORIGIN } from '@product/app-config-shared/local-preview-api-origin';
import { type OwnedGroup, ownGroup } from './serve-api';

const REPO_ROOT = join(import.meta.dirname, '../../..');
const HEALTH_URL = `${DEFAULT_LOCAL_PREVIEW_API_ORIGIN}/api/health`;
const API_LOG_PATH = join(REPO_ROOT, '.verify-api.log');
const DEFAULT_WAIT_MS = 240_000;
const POLL_MS = 500;

async function probeApiHealth(
  signal: AbortSignal,
  waitMs = 2000
): Promise<boolean> {
  try {
    const response = await globalHttpFetch(HEALTH_URL, {
      redirect: 'manual',
      signal: AbortSignal.any([signal, wallTimeoutSignal(waitMs)]),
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
    spawn('bun', ['run', '--filter', '@apps/api', 'test:integration'], {
      cwd: REPO_ROOT,
      stdio: 'inherit',
      env: process.env,
      detached: true,
    })
  );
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
  signal: AbortSignal,
  timeoutMs: number = Number(
    process.env['API_HEALTH_WAIT_MS'] ?? DEFAULT_WAIT_MS
  )
): Promise<void> {
  const deadline = monotonicClock.now() + timeoutMs;
  const maxProbes = Math.ceil(timeoutMs / POLL_MS);
  for (
    let probe = 0;
    probe < maxProbes && monotonicClock.now() < deadline;
    probe++
  ) {
    if (signal.aborted) return;
    const budget = Math.ceil(deadline - monotonicClock.now());
    if (budget <= 0) break;
    if (await probeApiHealth(signal, Math.min(budget, 2000))) {
      process.stdout.write(`[verify-api] ready ${HEALTH_URL}\n`);
      return;
    }
    if (signal.aborted) return;
    const delay = Math.min(POLL_MS, deadline - monotonicClock.now());
    if (delay > 0) await wallSleep(delay);
  }
  throw new Error(
    `[verify-api] timed out waiting for ${HEALTH_URL} (${String(timeoutMs)}ms)${formatApiLog()}`
  );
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

async function waitForApiOrExit(
  api: OwnedGroup,
  signal: AbortSignal
): Promise<void> {
  await Promise.race([
    waitForApiHealth(signal),
    api.exited.then((code) => {
      throw new Error(
        `[verify-api] API exited early (code ${String(code)}); see ${API_LOG_PATH}${formatApiLog()}`
      );
    }),
  ]);
}

export async function verifyApi(
  start: (() => OwnedGroup) | undefined,
  ready: (api: OwnedGroup, signal: AbortSignal) => Promise<void>,
  test: () => OwnedGroup,
  signal: AbortSignal
): Promise<number> {
  if (signal.aborted) return 1;
  const startup = new AbortController();
  const cancelled = Promise.withResolvers<number>();
  const cancel = () => cancelled.resolve(1);
  signal.addEventListener('abort', cancel, { once: true });
  let api: OwnedGroup | undefined;
  let tests: OwnedGroup | undefined;
  try {
    api = start?.();
    if (api)
      await Promise.race([ready(api, startup.signal), cancelled.promise]);
    if (signal.aborted) return 1;
    tests = test();
    const outcomes = [tests.exited, cancelled.promise];
    if (api) outcomes.push(api.exited.then(() => 1));
    return await Promise.race(outcomes);
  } finally {
    signal.removeEventListener('abort', cancel);
    startup.abort();
    await Promise.all([tests?.stop(), api?.stop()]);
  }
}

async function main(): Promise<number> {
  const controller = new AbortController();
  for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const)
    process.once(signal, () => controller.abort());
  const reuse = await probeApiHealth(controller.signal);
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
