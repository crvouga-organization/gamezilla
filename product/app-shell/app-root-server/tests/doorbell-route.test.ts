import { expect, test } from 'bun:test';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { createInMemoryPubSub } from '@platform/pubsub-shared/in-memory';
import type { PubSub } from '@platform/pubsub-shared/interface';
import {
  decodeHubGrants,
  encodeHubGrants,
  HUB_GRANTS_HEADER,
} from '@platform/pubsub-websocket-server/hub-http';
import {
  doorbellTopic,
  doorbellUrl,
} from '@product/app-module-shared/doorbell';
import { createDoorbellApp } from '@product/app-root-server/doorbell-route';
import type { ApiHonoEnv } from '@product/auth-shared/api-hono-env';
import { Hono } from 'hono';

const DOOR = 'space:room-1';

const openPubSub = () => createInMemoryPubSub({ logger: createNoopLogger() });

function recordingHub() {
  const visits: { readonly hub: string; readonly request: Request }[] = [];
  return {
    visits,
    bindings: {
      PUBSUB_HUB: {
        idFromName: (name: string) => ({ name }),
        get: (id: object) => ({
          fetch: async (request: Request) => {
            visits.push({
              hub: 'name' in id ? String(id.name) : 'unnamed',
              request,
            });
            return new Response(null, { status: 200 });
          },
        }),
      },
    },
  };
}

function openServer(pubsub: PubSub | null = openPubSub()) {
  const app = new Hono<ApiHonoEnv>().route('/api', createDoorbellApp(pubsub));
  const hub = recordingHub();
  const at = (path: string) => `https://api.test${path}`;
  return {
    ...hub,
    listen: (
      path: string,
      headers: Record<string, string> = { upgrade: 'websocket' },
      bindings: object = hub.bindings
    ) => app.request(at(path), { headers }, bindings),
    ring: (path: string) => app.request(at(path), { method: 'POST' }),
  };
}

test('anyone can listen at one door, and hears that door only', async () => {
  const server = openServer();

  const answer = await server.listen(doorbellUrl(DOOR), {
    upgrade: 'websocket',
    [HUB_GRANTS_HEADER]: encodeHubGrants(['user:somebody-else']),
  });

  expect(answer.status).toBe(200);
  expect(server.visits).toHaveLength(1);
  expect(server.visits[0]?.hub).toBe(doorbellTopic(DOOR));
  expect(
    decodeHubGrants(
      server.visits[0]?.request.headers.get(HUB_GRANTS_HEADER) ?? null
    )
  ).toEqual([doorbellTopic(DOOR)]);
});

test('a ring tells the door that somebody is there, and nothing more', async () => {
  const pubsub = openPubSub();
  const heard: unknown[] = [];
  const next: unknown[] = [];
  pubsub.subscribe(doorbellTopic(DOOR), (data) => heard.push(data));
  pubsub.subscribe(doorbellTopic('space:room-2'), (data) => next.push(data));

  const answer = await openServer(pubsub).ring(doorbellUrl(DOOR));

  expect(answer.status).toBe(204);
  expect(heard).toEqual([{ rung: true }]);
  expect(next).toEqual([]);
});

test.each([
  '/api/pubsub/doorbell',
  '/api/pubsub/doorbell?door=',
  '/api/pubsub/doorbell?door=user%3A..%2Fsecret',
  `/api/pubsub/doorbell?door=space%3A${'a'.repeat(65)}`,
])('%s names no door', async (path) => {
  const server = openServer();
  expect((await server.listen(path)).status).toBe(400);
  expect((await server.ring(path)).status).toBe(400);
  expect(server.visits).toEqual([]);
});

test('listening needs an open line', async () => {
  const server = openServer();
  expect((await server.listen(doorbellUrl(DOOR), {})).status).toBe(426);
  expect(
    (await server.listen(doorbellUrl(DOOR), { upgrade: 'websocket' }, {}))
      .status
  ).toBe(503);
  expect(server.visits).toEqual([]);
});

test('a ring that cannot be passed on says so', async () => {
  const closed = openPubSub();
  closed.close();
  expect((await openServer(closed).ring(doorbellUrl(DOOR))).status).toBe(503);
  expect((await openServer(null).ring(doorbellUrl(DOOR))).status).toBe(503);
});
