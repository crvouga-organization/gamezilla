import { zValidator } from '@hono/zod-validator';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { liveWatchRequestSchema } from '@product/observatory-shared/live-reporting';
import { liveHeartbeatSchema } from '@product/observatory-shared/live-session';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { LiveDevice } from './live-sessions';
import type { ObservatoryPorts } from './ports';
import { UserObservatory } from './user-observatory';

const LIVE_REPORT_MAX_BYTES = 801_024;

export type LiveReportRouteDeps = {
  readonly getDb: () => SqlClient;
  readonly ports: ObservatoryPorts;
  readonly identify: (request: Request) => Promise<LiveDevice | null>;
};

export function createLiveReportRoutes(deps: LiveReportRouteDeps) {
  const live = () => new UserObservatory(deps.getDb(), deps.ports);
  const device = async (request: Request) => deps.identify(request);
  return new Hono()
    .use('*', bodyLimit({ maxSize: LIVE_REPORT_MAX_BYTES }))
    .post('/heartbeat', zValidator('json', liveHeartbeatSchema), async (c) => {
      const app = await device(c.req.raw);
      if (app === null) return c.json({ error: 'Sign-in required' }, 401);
      return c.json(await live().heartbeat(app, c.req.valid('json')));
    })
    .post('/watch', zValidator('json', liveWatchRequestSchema), async (c) => {
      const app = await device(c.req.raw);
      if (app === null) return c.json({ error: 'Sign-in required' }, 401);
      return (await live().watch(app, c.req.valid('json').sessionId))
        ? c.json({ asked: true as const })
        : c.json({ error: 'Permission required' }, 403);
    })
    .post('/end', async (c) => {
      const app = await device(c.req.raw);
      if (app === null) return c.json({ error: 'Sign-in required' }, 401);
      await live().end(app);
      return c.json({ ended: true as const });
    });
}

export type LiveReportRPC = ReturnType<typeof createLiveReportRoutes>;
