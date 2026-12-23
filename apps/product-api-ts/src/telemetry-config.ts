import {
  missingTelemetryArchiveSettings,
  telemetryArchiveStore,
} from '@libs/app-root-server-ts/telemetry-archive-store';
import type { ApiWorkerEnv, RoomNamespace } from '@libs/app-root-shared-ts/env';
import { readDeploymentProtection } from '@libs/app-root-shared-ts/env';
import { serviceName } from '@libs/product-identity-shared-ts/technical-names';
import type { HttpClient } from '@pkgs/http-client-shared-ts/types';
import type { ObjectStore } from '@pkgs/object-store-root-shared-ts/interface';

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

export function deployedMetricsAggregate(
  env: TelemetrySinkEnv & Pick<ApiWorkerEnv, 'PUBSUB_HUB'>
): RoomNamespace | undefined {
  return hasTelemetryArchive(env) ? env.PUBSUB_HUB : undefined;
}

const PRODUCTION_TRACE_SAMPLE_RATIO = 0.001;

type ProtectionEnv = Pick<ApiWorkerEnv, 'DEPLOYMENT_PROTECTION'>;

export function traceSampleRatioForEnv(env: ProtectionEnv): number {
  return readDeploymentProtection(env) === 'production'
    ? PRODUCTION_TRACE_SAMPLE_RATIO
    : 1;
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
