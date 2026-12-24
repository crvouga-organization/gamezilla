import {
  missingTelemetryArchiveSettings,
  type TelemetryArchiveEnv,
  telemetryArchiveStore,
} from '@libs/app-root-server-ts/telemetry-archive-store';
import type { HttpClient } from '@pkgs/http-client-shared-ts/types';
import type { MetricSource } from '@pkgs/observability-archive-shared-ts/metric-archive';
import { createArchiveMetricSource } from '@pkgs/observability-archive-shared-ts/metric-archive';
import type { TelemetryStore } from '@pkgs/observability-archive-shared-ts/telemetry-archive';
import { cachedMetricSource } from './metric-cache';

export class TelemetryArchiveSettingsError extends Error {
  override readonly name = 'TelemetryArchiveSettingsError';
}

export function requireTelemetryArchive(
  env: TelemetryArchiveEnv,
  http: HttpClient
): TelemetryStore {
  const missing = missingTelemetryArchiveSettings(env);
  const store = missing.length === 0 ? telemetryArchiveStore(env, http) : null;
  if (store === null) {
    throw new TelemetryArchiveSettingsError(
      `${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} not set. The service level objectives read metrics from the telemetry archive in the object store with the environment's S3_* settings; the GitHub environment and the secrets store hold them, and \`bun run tools\` shows what a store holds.`
    );
  }
  return store;
}

export function archiveMetricSource(input: {
  readonly env: TelemetryArchiveEnv;
  readonly http: HttpClient;
  readonly environment: string;
  readonly now: () => number;
  readonly compact: boolean;
}): MetricSource {
  return cachedMetricSource(
    createArchiveMetricSource({
      store: requireTelemetryArchive(input.env, input.http),
      environment: input.environment,
      now: input.now,
      compact: input.compact,
    })
  );
}
