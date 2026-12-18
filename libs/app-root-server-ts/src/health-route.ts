import type { ApiHonoEnv } from '@libs/auth-shared-ts/api-hono-env';
import { Hono } from 'hono';
import {
  HEALTH_HEADERS,
  type HealthAppDeps,
  readiness,
} from './readiness-probe';

export type {
  HealthAppDeps,
  HealthCheckResult,
  HealthStatus,
  ReadinessBody,
} from './readiness-probe';
export {
  probePostgres,
  probePubSub,
  READINESS_CHECK_TIMEOUT_MS,
  readiness,
} from './readiness-probe';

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
