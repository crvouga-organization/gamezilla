import type { ApiWorkerEnv, RoomNamespace } from '@libs/app-root-shared-ts/env';
import { readDeploymentProtection } from '@libs/app-root-shared-ts/env';
import { serviceName } from '@libs/product-identity-shared-ts/technical-names';

export const ROOM_SERVICE_NAME = serviceName('room-server');

export function isDeployed(env: {
  readonly DEPLOYMENT_PROTECTION?: string;
}): boolean {
  return Boolean(env.DEPLOYMENT_PROTECTION?.trim());
}

type CollectorEnv = {
  readonly DEPLOYMENT_PROTECTION?: string;
  readonly OBSERVABILITY_ENABLED?: string;
};

export function collector(
  env: CollectorEnv,
  url: string | undefined
): string | undefined {
  if (env.OBSERVABILITY_ENABLED?.trim() === '0') return undefined;
  const trimmed = url?.trim();
  return trimmed === undefined || trimmed.length === 0 ? undefined : trimmed;
}

export function localMetricsCollector(
  env: CollectorEnv,
  url: string | undefined
): string | undefined {
  return isDeployed(env) ? undefined : collector(env, url);
}

export function deployedMetricsAggregate(
  env: Pick<
    ApiWorkerEnv,
    | 'DEPLOYMENT_PROTECTION'
    | 'OBSERVABILITY_ENABLED'
    | 'OBSERVABILITY_METRICS_URL'
    | 'PUBSUB_HUB'
  >
): RoomNamespace | undefined {
  if (!isDeployed(env)) return undefined;
  if (collector(env, env.OBSERVABILITY_METRICS_URL) === undefined)
    return undefined;
  return env.PUBSUB_HUB;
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

export function telemetryIsDisabled(env: ApiWorkerEnv): boolean {
  const collectorUrl = collector(env, env.OBSERVABILITY_COLLECTOR_URL);
  return (
    env.OBSERVABILITY_ENABLED?.trim() === '0' ||
    (collectorUrl === undefined && !isDeployed(env))
  );
}
