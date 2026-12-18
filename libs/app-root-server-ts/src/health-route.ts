import type { ApiHonoEnv } from '@libs/auth-shared-ts/api-hono-env';
import { Hono } from 'hono';
import {
  HEALTH_HEADERS,
  type HealthAppDeps,
  type HealthCheckResult,
  type HealthStatus,
  probePostgres,
  probePubSub,
  READINESS_CHECK_TIMEOUT_MS,
  type ReadinessBody,
  readiness,
} from './readiness';

export {
  HEALTH_HEADERS,
  type HealthAppDeps,
  type HealthCheckResult,
  type HealthStatus,
  probePostgres,
  probePubSub,
  READINESS_CHECK_TIMEOUT_MS,
  type ReadinessBody,
  readiness,
};

export function createHealthApp(deps: HealthAppDeps) {
  return new Hono<ApiHonoEnv>()
    .get('/health', (c) => c.json({ status: 'ok' }, 200))
    .get('/health/ready', async (c) => {
      const body = await readiness(deps, c.get('sqlClient'));
      return c.body(JSON.stringify(body), body.status === 'pass' ? 200 : 503, {
        ...HEALTH_HEADERS,
      });
    });
}
