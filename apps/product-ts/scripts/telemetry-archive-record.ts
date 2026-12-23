// @io-wall-ok random environment

import {
  missingTelemetryArchiveSettings,
  type TelemetryArchiveEnv,
  telemetryArchiveStore,
} from '@libs/app-root-server-ts/telemetry-archive-store';
import { wallClock, wallTimers } from '@pkgs/clock-shared-ts/wall';
import { createDeadlineFetch } from '@pkgs/http-client-shared-ts/deadline-fetch';
import { createGlobalHttpClient } from '@pkgs/http-client-shared-ts/global';
import type { HttpClient } from '@pkgs/http-client-shared-ts/types';
import { writeTelemetryDocument } from '@pkgs/observability-archive-shared-ts/telemetry-archive';

export type RecordOutcome =
  | { readonly recorded: true }
  | { readonly recorded: false; readonly reason: string };

export async function recordMetricsDocument(input: {
  readonly body: string;
  readonly environment: string;
  readonly settings: TelemetryArchiveEnv;
  readonly http: HttpClient;
  readonly atMs: number;
  readonly id: string;
}): Promise<RecordOutcome> {
  const missing = missingTelemetryArchiveSettings(input.settings);
  const store = telemetryArchiveStore(input.settings, input.http);
  if (missing.length > 0 || store === null) {
    return {
      recorded: false,
      reason: `${missing.join(', ')} must be set for the telemetry archive`,
    };
  }
  try {
    await writeTelemetryDocument(store, {
      environment: input.environment,
      signal: 'metrics',
      atMs: input.atMs,
      id: input.id,
      body: new TextEncoder().encode(input.body),
    });
    return { recorded: true };
  } catch (cause) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    return {
      recorded: false,
      reason: `the telemetry archive did not store the sample (${reason})`,
    };
  }
}

export function recordMetrics(input: {
  readonly body: string;
  readonly environment: string;
}): Promise<RecordOutcome> {
  return recordMetricsDocument({
    ...input,
    settings: process.env,
    http: {
      fetch: createDeadlineFetch({
        fetch: createGlobalHttpClient().fetch,
        timers: wallTimers,
        timeoutMs: 15_000,
      }),
    },
    atMs: wallClock.now(),
    id: crypto.randomUUID(),
  });
}
