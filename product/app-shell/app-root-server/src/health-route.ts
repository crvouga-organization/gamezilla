import type { ApiHonoEnv } from '@product/auth-shared/api-hono-env';
import { Hono } from 'hono';
import {
  HEALTH_HEADERS,
  type HealthAppDeps,
  probePubSub,
  READINESS_CHECK_TIMEOUT_MS,
  type ReadinessBody,
  readiness,
} from './readiness';

export {
  type HealthAppDeps,
  probePubSub,
  READINESS_CHECK_TIMEOUT_MS,
  type ReadinessBody,
  readiness,
};

export function createHealthApp(deps: HealthAppDeps) {
  const ready = async (c: Parameters<Parameters<typeof Hono>[0]>[0]) => {
    const body = await readiness(deps, c.get('sqlClient'));
    return c.body(JSON.stringify(body), body.status === 'pass' ? 200 : 503, {
      ...HEALTH_HEADERS,
    });
  };
  return new Hono<ApiHonoEnv>()
    .get('/health', (c) => c.json({ status: 'ok' }, 200))
    .get('/health/ready', ready)
    .get('/api/health/ready', ready);
}
