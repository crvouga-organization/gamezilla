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
  decodeHubListenOnly,
  HUB_LISTEN_ONLY_HEADER,
} from '@platform/pubsub-websocket-server/hub-listen-only';
import {
  DOORBELL_HUB_COUNT,
  doorbellHubName,
  doorbellTopic,
  doorbellUrl,
} from '@product/app-module-shared/doorbell';
import { createDoorbellApp } from '@product/app-root-server/doorbell-route';
import type { ApiHonoEnv } from '@product/auth-shared/api-hono-env';
import { Hono } from 'hono';

const DOOR = 'space:room-1';

const openPubSub = () => createInMemoryPubSub({ logger: createNoopLogger() });

function recordingHub() {
  const visits: {
    readonly hub: string;
    readonly request: Request;
    readonly options: { readonly locationHint?: string } | undefined;
  }[] = [];
  return {
    visits,
    bindings: {
      PUBSUB_HUB: {
        idFromName: (name: string) => ({ name }),
        get: (id: object, options?: { readonly locationHint?: string }) => ({
          fetch: async (request: Request) => {
            visits.push({
              hub: 'name' in id ? String(id.name) : 'unnamed',
              request,
              options,
            });
            return new Response(null, { status: 200 });
          },
        }),
      },
    },
  };
}

function openServer(
  pubsub: PubSub | null = openPubSub(),
  now: () => number = () => 1_750_000_000_000
) {
  const app = new Hono<ApiHonoEnv>().route(
    '/api',
    createDoorbellApp(pubsub, { now })
  );
  const hub = recordingHub();
  const at = (path: string) => `https://api.test${path}`;
  return {
    ...hub,
    listen: (
      path: string,
      headers: Record<string, string> = { upgrade: 'websocket' },
      bindings: object = hub.bindings
    ) => app.request(at(path), { headers }, bindings),
    ring: (
      path: string,
      headers: Record<string, string> = {},
      bindings: object = {}
    ) => app.request(at(path), { method: 'POST', headers }, bindings),
  };
}

test('anyone can listen at one space door as listen-only, and hears that door only', async () => {
  const server = openServer();

  const answer = await server.listen(doorbellUrl(DOOR), {
    upgrade: 'websocket',
    [HUB_GRANTS_HEADER]: encodeHubGrants(['user:somebody-else']),
    [HUB_LISTEN_ONLY_HEADER]: '0',
  });

  expect(answer.status).toBe(200);
  expect(server.visits).toHaveLength(1);
  expect(server.visits[0]?.hub).toBe(doorbellHubName(doorbellTopic(DOOR)));
  expect(server.visits[0]?.options).toEqual({ locationHint: 'enam' });
  expect(
    decodeHubGrants(
      server.visits[0]?.request.headers.get(HUB_GRANTS_HEADER) ?? null
    )
  ).toEqual([doorbellTopic(DOOR)]);
  expect(
    decodeHubListenOnly(
      server.visits[0]?.request.headers.get(HUB_LISTEN_ONLY_HEADER) ?? null
    )
  ).toBe(true);
});

test('many random space doors stay within the bounded hub pool', async () => {
  const server = openServer();
  for (let i = 0; i < 64; i += 1) {
    const answer = await server.listen(doorbellUrl(`space:rand-${String(i)}`), {
      upgrade: 'websocket',
      'cf-connecting-ip': `198.51.100.${String(i)}`,
    });
    expect(answer.status).toBe(200);
  }
  const distinctHubs = new Set(server.visits.map((visit) => visit.hub));
  expect(distinctHubs.size).toBeGreaterThan(1);
  expect(distinctHubs.size).toBeLessThanOrEqual(DOORBELL_HUB_COUNT);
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
  '/api/pubsub/doorbell?door=a%3Aarbitrary',
  '/api/pubsub/doorbell?door=user%3Aabc',
  '/api/pubsub/doorbell?door=user%3A..%2Fsecret',
  `/api/pubsub/doorbell?door=space%3A${'a'.repeat(65)}`,
])('%s names no door', async (path) => {
  const server = openServer();
  expect((await server.listen(path)).status).toBe(400);
  expect((await server.ring(path)).status).toBe(400);
  expect(server.visits).toEqual([]);
});

test('doorbell rate limits bursts per door and per IP without trusting origin rotation', async () => {
  let nowMs = 1_750_000_000_000;
  const server = openServer(openPubSub(), () => nowMs);
  for (let i = 0; i < 20; i += 1) {
    const answer = await server.ring(doorbellUrl(DOOR), {
      origin: `https://fake-${String(i)}.example`,
    });
    expect(answer.status).toBe(204);
  }
  const throttled = await server.ring(doorbellUrl(DOOR), {
    origin: 'https://fake-99.example',
  });
  expect(throttled.status).toBe(429);
  expect(throttled.headers.get('retry-after')).toBe('60');

  nowMs += 60_000;
  expect((await server.ring(doorbellUrl(DOOR))).status).toBe(204);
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

test('edge rate limit binding rejects doorbell listen and ring with hashed keys', async () => {
  const server = openServer();
  const seenKeys: string[] = [];
  const deny = {
    limit: ({ key }: { readonly key: string }) => {
      seenKeys.push(key);
      return Promise.resolve({ success: false });
    },
  };
  const ip = '203.0.113.42';
  const forwardedIp = '198.51.100.7';

  const deniedListen = await server.listen(
    doorbellUrl(DOOR),
    { upgrade: 'websocket', 'cf-connecting-ip': ip },
    { ...server.bindings, DOORBELL_LIMITER: deny }
  );
  expect(deniedListen.status).toBe(429);
  expect(deniedListen.headers.get('retry-after')).toBe('60');
  expect(await deniedListen.json()).toEqual({ error: 'rate_limited' });
  expect(server.visits).toEqual([]);

  const deniedRing = await server.ring(
    doorbellUrl(DOOR),
    { 'x-forwarded-for': `${forwardedIp}, 10.0.0.1` },
    { DOORBELL_LIMITER: deny }
  );
  expect(deniedRing.status).toBe(429);
  expect(deniedRing.headers.get('retry-after')).toBe('60');
  expect(seenKeys).toHaveLength(2);
  expect(seenKeys[0]).toMatch(/^doorbell:listen:[0-9a-f]{32}$/);
  expect(seenKeys[1]).toMatch(/^doorbell:ring:[0-9a-f]{32}$/);
  expect(seenKeys[0]).not.toContain(ip);
  expect(seenKeys[1]).not.toContain(forwardedIp);
});

test('doorbell fails open when the edge rate limit binding throws', async () => {
  const server = openServer();
  const broken = {
    limit: () => Promise.reject(new Error('limiter unavailable')),
  };
  const listen = await server.listen(
    doorbellUrl(DOOR),
    { upgrade: 'websocket' },
    { ...server.bindings, DOORBELL_LIMITER: broken }
  );
  expect(listen.status).toBe(200);
  const ring = await server.ring(
    doorbellUrl(DOOR),
    {},
    { DOORBELL_LIMITER: broken }
  );
  expect(ring.status).toBe(204);
});
