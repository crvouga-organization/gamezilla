import type { PubSub } from '@platform/pubsub-shared/interface';
import { hubUpgradeRequest } from '@platform/pubsub-websocket-server/hub-ring';
import { askedDoor, doorbellTopic } from '@product/app-module-shared/doorbell';
import type { ApiHonoEnv } from '@product/auth-shared/api-hono-env';
import { type Context, Hono } from 'hono';

const ROUTE = '/pubsub/doorbell';

async function listenAtDoor(c: Context<ApiHonoEnv>): Promise<Response> {
  const door = askedDoor(c.req.url);
  if (door === null) return c.json({ error: 'unknown_door' }, 400);
  if (c.req.header('upgrade')?.toLowerCase() !== 'websocket')
    return c.json({ error: 'upgrade_required' }, 426);
  const hub = c.env?.PUBSUB_HUB;
  if (hub === undefined) return c.json({ error: 'unavailable' }, 503);
  const topic = doorbellTopic(door);
  return hub
    .get(hub.idFromName(topic))
    .fetch(hubUpgradeRequest(c.req.raw, [topic], null));
}

export function createDoorbellApp(pubsub: PubSub | null) {
  return new Hono<ApiHonoEnv>()
    .get(ROUTE, listenAtDoor)
    .post(ROUTE, async (c) => {
      const door = askedDoor(c.req.url);
      if (door === null) return c.json({ error: 'unknown_door' }, 400);
      if (pubsub === null) return c.json({ error: 'unavailable' }, 503);
      try {
        await pubsub.publish(doorbellTopic(door), { rung: true });
      } catch {
        return c.json({ error: 'unavailable' }, 503);
      }
      return c.body(null, 204);
    });
}
