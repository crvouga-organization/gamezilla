import type { HttpClient } from '@platform/http-client-shared/types';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import {
  missingTelemetryArchiveSettings,
  telemetryArchiveStore,
} from '@product/app-root-server/telemetry-archive-store';
import type { ApiWorkerEnv } from '@product/app-root-shared/env';
import { readDeploymentProtection } from '@product/app-root-shared/env';
import { serviceName } from '@product/product-identity-shared/technical-names';

export const ROOM_SERVICE_NAME = serviceName('room-server');

export function isDeployed(env: {
  readonly DEPLOYMENT_PROTECTION?: string;
}): boolean {
  return Boolean(env.DEPLOYMENT_PROTECTION?.trim());
}

export type OtlpUrls = Readonly<Record<'traces' | 'logs' | 'metrics', string>>;

export type TelemetrySinkEnv = Pick<
  ApiWorkerEnv,
  | 'DEPLOYMENT_ENVIRONMENT'
  | 'DEPLOYMENT_PROTECTION'
  | 'OBSERVABILITY_ENABLED'
  | 'OTEL_EXPORTER_OTLP_ENDPOINT'
  | 'S3_ACCESS_KEY_ID'
  | 'S3_SECRET_ACCESS_KEY'
  | 'S3_BUCKET'
  | 'S3_ENDPOINT'
  | 'S3_REGION'
>;

function archiveSettings(env: TelemetrySinkEnv) {
  return {
    S3_ACCESS_KEY_ID: env.S3_ACCESS_KEY_ID,
    S3_SECRET_ACCESS_KEY: env.S3_SECRET_ACCESS_KEY,
    S3_BUCKET: env.S3_BUCKET,
    S3_ENDPOINT: env.S3_ENDPOINT,
    S3_REGION: env.S3_REGION,
  };
}

function hasTelemetryArchive(env: TelemetrySinkEnv): boolean {
  return (
    isDeployed(env) &&
    !observabilityOff(env) &&
    missingTelemetryArchiveSettings(archiveSettings(env)).length === 0
  );
}

export function localOtlpUrls(
  endpoint: string | undefined
): OtlpUrls | undefined {
  const base = endpoint?.trim().replace(/\/+$/, '') ?? '';
  if (base.length === 0) return undefined;
  return {
    traces: `${base}/v1/traces`,
    logs: `${base}/v1/logs`,
    metrics: `${base}/v1/metrics`,
  };
}

export function deployedTelemetryArchive(
  env: TelemetrySinkEnv,
  http: HttpClient
): ObjectStore | null {
  if (!hasTelemetryArchive(env)) return null;
  return telemetryArchiveStore(archiveSettings(env), http);
}

export function observabilityOff(env: TelemetrySinkEnv): boolean {
  return env.OBSERVABILITY_ENABLED?.trim() === '0';
}

const PRODUCTION_TRACE_SAMPLE_RATIO = 0.001;
const PRODUCTION_METRIC_SAMPLE_RATIOS = {
  worker: 0.01,
  room: 0.001,
  browser: 0.05,
} as const;
const FULL_METRIC_SAMPLE_RATIOS = {
  worker: 1,
  room: 1,
  browser: 1,
} as const;

export type MetricSampleRatios = {
  readonly worker: number;
  readonly room: number;
  readonly browser: number;
};

type ProtectionEnv = Pick<ApiWorkerEnv, 'DEPLOYMENT_PROTECTION'>;

export function traceSampleRatioForEnv(env: ProtectionEnv): number {
  return readDeploymentProtection(env) === 'production'
    ? PRODUCTION_TRACE_SAMPLE_RATIO
    : 1;
}

export function metricSampleRatiosForEnv(
  env: ProtectionEnv
): MetricSampleRatios {
  return readDeploymentProtection(env) === 'production'
    ? PRODUCTION_METRIC_SAMPLE_RATIOS
    : FULL_METRIC_SAMPLE_RATIOS;
}

export function flushesTogether(env: ProtectionEnv): boolean {
  return readDeploymentProtection(env) === 'production';
}

export function telemetryIsDisabled(env: TelemetrySinkEnv): boolean {
  if (observabilityOff(env)) return true;
  return (
    !isDeployed(env) &&
    localOtlpUrls(env.OTEL_EXPORTER_OTLP_ENDPOINT) === undefined
  );
}
