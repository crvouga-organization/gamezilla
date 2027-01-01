import type { ApiHonoEnv } from '@product/auth-shared/api-hono-env';
import { type Context, Hono } from 'hono';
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

export function createHealthApp(
  deps: HealthAppDeps,
  mountedAt: '/' | '/api' = '/'
) {
  const ready = async (c: Context<ApiHonoEnv>) => {
    const body = await readiness(deps, c.get('sqlClient'));
    return c.body(JSON.stringify(body), body.status === 'pass' ? 200 : 503, {
      ...HEALTH_HEADERS,
    });
  };
  const app = new Hono<ApiHonoEnv>()
    .get('/health', (c) => c.json({ status: 'ok' }, 200))
    .get('/health/ready', ready);
  if (mountedAt === '/') app.get('/api/health/ready', ready);
  return app;
}
