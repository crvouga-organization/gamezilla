// @io-wall-ok timers

import type { Timers } from '@platform/clock-shared/types';
import type { HttpClient, HttpFetch } from '@platform/http-client-shared/types';
import { warmWebSqlClient } from '@platform/sql-client-sqlite-web-client/warm-web-sql-client';
import {
  pendingInteractionRequestTraceparent,
  runInInteractionRequestContext,
} from '@platform/sync-engine-shared/interaction-correlation';
import { preloadOpening } from '@platform/ui-recovery-client/opening';
import { evaluateOpeningStages } from './evaluate-opening-stages';
import { hasAnyPriorLocalDatabase } from './local-db-boot-marker';
import type { OfflineNetworkController } from './offline-network-controller';
import { createOfflineHttp } from './offline-network-http';
import { personalApiPath } from './personal-request';
import { refreshStartupModulesFromOrigin } from './refresh-startup-modules';
import { wallStartupProgress } from './startup-progress';
import { type StartupStallWatch, watchStartupStall } from './startup-stall';

export { wallCreateId } from './wall-create-id';

type BrowserTimerHandle = ReturnType<typeof setTimeout>;

function isBrowserTimerHandle(handle: unknown): handle is BrowserTimerHandle {
  return (
    typeof handle === 'number' ||
    (typeof handle === 'object' && handle !== null)
  );
}

const startupTimers: Timers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (handle) => {
    if (isBrowserTimerHandle(handle)) clearTimeout(handle);
  },
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: (handle) => {
    if (isBrowserTimerHandle(handle)) clearInterval(handle);
  },
};

export function watchStartupStallOnWall(
  watch: Omit<StartupStallWatch, 'timers' | 'progress'>
): void {
  watchStartupStall({
    ...watch,
    timers: startupTimers,
    progress: wallStartupProgress,
  });
}

export function evaluateOpeningStagesOnWall(document: Document): Promise<void> {
  const scheduler = globalThis.scheduler;
  if (typeof scheduler === 'undefined' || typeof scheduler.yield !== 'function')
    return evaluateOpeningStages(document, startupTimers);
  return evaluateOpeningStages(document, startupTimers, undefined, {
    yieldTask: () => scheduler.yield(),
  });
}

export function preloadStagedModulesOnWall(name: string): void {
  preloadOpening(document, `staged:${name}`);
}

export function evaluateStagedModulesOnWall(name: string): Promise<void> {
  return evaluateOpeningStages(document, startupTimers, undefined, {
    name: `staged:${name}`,
  }).catch(() => undefined);
}

export function refreshStartupModulesOnWall(document: Document): Promise<void> {
  return refreshStartupModulesFromOrigin(document, startupTimers);
}

function wallFetch(
  send: HttpFetch,
  input: RequestInfo | URL,
  init?: RequestInit
) {
  const traceparent = pendingInteractionRequestTraceparent();
  if (traceparent === undefined || personalApiPath(input) === null)
    return send(input, init);
  const headers = new Headers(
    input instanceof Request ? input.headers : undefined
  );
  for (const [key, value] of new Headers(init?.headers)) {
    headers.set(key, value);
  }
  if (!headers.has('traceparent')) headers.set('traceparent', traceparent);
  const run = () => send(input, { ...init, headers });
  return runInInteractionRequestContext(traceparent, run);
}

export function createWallTracedHttp(http: HttpClient): HttpClient {
  const { fetch: send } = http;
  return {
    fetch: (input, init) => wallFetch(send, input, init),
  };
}

export function createWallOfflineHttp(
  offline: OfflineNetworkController,
  http: HttpClient
): HttpClient {
  const { fetch: send } = http;
  return {
    fetch: createOfflineHttp(offline, (input, init) =>
      wallFetch(send, input, init)
    ),
  };
}

declare const __SQLITE_TRANSACTION_PROGRAM__: string | undefined;

export function returningLaunchProgram(): string | undefined {
  return typeof __SQLITE_TRANSACTION_PROGRAM__ === 'string' &&
    hasAnyPriorLocalDatabase()
    ? __SQLITE_TRANSACTION_PROGRAM__
    : undefined;
}

export function warmLocalDatabase(): void {
  warmWebSqlClient(returningLaunchProgram());
}
