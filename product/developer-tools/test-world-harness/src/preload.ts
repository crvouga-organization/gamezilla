// @io-wall-ok process environment

import { afterAll, afterEach } from 'bun:test';
import { AsyncLocalStorage as NodeAsyncLocalStorage } from 'node:async_hooks';
import {
  setDomWindow,
  stayOnSite,
} from '@platform/bun-test-solid-client/register';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import { setDefaultLogLevel } from '@platform/logger-shared/logger';
import { createNodeFsObjectStore } from '@platform/object-store-node-fs-server/impl-node-fs';
import { wallNodeFs } from '@platform/object-store-node-fs-server/wall-node-fs';
import { NdjsonSpanExporter } from '@platform/observability-runtime-shared/ndjson-exporter';
import type { NodeTelemetry } from '@platform/observability-server/node-node';
import { createNodeTelemetry } from '@platform/observability-server/node-node';
import { ATTR } from '@platform/observability-shared/attributes';
import { reportStrayErrors } from '@platform/test-runtime-shared/stray-errors';
import { PRODUCT_CRASHES } from './product-crashes';

declare global {
  var AsyncLocalStorage: typeof NodeAsyncLocalStorage | undefined;
}

if (typeof globalThis.AsyncLocalStorage !== 'function')
  globalThis.AsyncLocalStorage = NodeAsyncLocalStorage;

process.env['VITE_TEST_HOOKS'] = '1';
process.env['HARNESS_WITH_DOM'] = process.env['HARNESS_WITH_DOM'] ?? '1';

setDomWindow({ width: 390, height: 844, url: 'http://localhost:8081/' });
stayOnSite();
globalThis.scheduler = {
  yield: () => Promise.resolve(),
  postTask: () => Promise.reject(new Error('nobody posts tasks here yet')),
};

setDefaultLogLevel('error');
reportStrayErrors(PRODUCT_CRASHES);

const telemetry = createArtifactTelemetry();
if (telemetry !== undefined) {
  afterEach(() => flushWithTimeout(telemetry));
  afterAll(() => shutdownWithTimeout(telemetry));
}

const origError = console.error.bind(console);
console.error = (...args: unknown[]) => {
  const text = args
    .map((a) =>
      typeof a === 'string' ? a : a instanceof Error ? a.message : ''
    )
    .join(' ');
  if (text.includes('Cannot log after tests are done')) return;
  if (text.includes('Database is closed')) return;
  if (text.includes('createHarness: server disposed')) return;
  origError(...args);
};

function createArtifactTelemetry(): NodeTelemetry | undefined {
  const rootDir = process.env['OBS_TRACE_ARTIFACT_DIR'];
  if (rootDir === undefined || rootDir.trim() === '') return undefined;
  const store = createNodeFsObjectStore({
    rootDir,
    fs: wallNodeFs(),
    layout: 'tree',
  });
  return createNodeTelemetry({
    serviceName: process.env['OBS_TEST_SERVICE'] ?? 'harness-spec',
    serviceVersion: process.env['GITHUB_SHA'] ?? 'local',
    environment: process.env['GITHUB_ACTIONS'] === 'true' ? 'ci' : 'test',
    buildSha: process.env['GITHUB_SHA'] ?? 'local',
    ...(process.env['OBS_TEST_ID'] === undefined
      ? {}
      : {
          resourceAttributes: {
            [ATTR.APP_TEST_ID]: process.env['OBS_TEST_ID'],
          },
        }),
    exporter: new NdjsonSpanExporter({
      store,
      key: `spans.${String(process.pid)}.ndjson`,
    }),
  });
}

function settleWithin(task: Promise<void>, timeoutMs: number): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    const timer = wallTimers.setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve();
    }, timeoutMs);
    void task.then(
      () => {
        if (settled) return;
        settled = true;
        wallTimers.clearTimeout(timer);
        resolve();
      },
      () => {
        if (settled) return;
        settled = true;
        wallTimers.clearTimeout(timer);
        resolve();
      }
    );
  });
}

function flushWithTimeout(runtime: NodeTelemetry): Promise<void> {
  return settleWithin(runtime.forceFlush(), 2_000);
}

function shutdownWithTimeout(runtime: NodeTelemetry): Promise<void> {
  return settleWithin(runtime.shutdown(), 2_000);
}
