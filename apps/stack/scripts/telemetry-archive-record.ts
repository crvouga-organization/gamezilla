// @io-wall-ok random environment

import { wallClock } from '@platform/clock-shared/wall';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import { createDeadlineFetch } from '@platform/http-client-shared/deadline-fetch';
import { createGlobalHttpClient } from '@platform/http-client-shared/global';
import type { HttpClient } from '@platform/http-client-shared/types';
import { writeTelemetryDocument } from '@platform/observability-archive-shared/telemetry-archive';
import {
  missingTelemetryArchiveSettings,
  type TelemetryArchiveEnv,
  telemetryArchiveStore,
} from '@product/app-root-server/telemetry-archive-store';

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
