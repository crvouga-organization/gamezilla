import { afterEach, expect, spyOn, test } from 'bun:test';
import { PubSubHub } from '@apps/api/pubsub-hub';

const ENV = {
  DEPLOYMENT_ENVIRONMENT: 'prd',
  DEPLOYMENT_PROTECTION: 'production',
  S3_ACCESS_KEY_ID: 'key',
  S3_SECRET_ACCESS_KEY: 'secret',
  S3_BUCKET: 'objects',
  S3_ENDPOINT: 'https://objects.example.test',
  S3_REGION: 'auto',
};

const undo: (() => void)[] = [];
afterEach(() => {
  for (const restore of undo.splice(0)) restore();
});

function archiveRequests() {
  const paths: string[] = [];
  const spy = spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(
      async (...[input, init]: Parameters<typeof fetch>) => {
        const request = new Request(input, init);
        paths.push(`${request.method} ${new URL(request.url).pathname}`);
        return new Response(null);
      },
      { preconnect: () => {} }
    )
  );
  undo.push(() => spy.mockRestore());
  return paths;
}

function hubWithStorage() {
  const kept = new Map<string, unknown>();
  return new PubSubHub(
    {
      storage: {
        get: async (key) => kept.get(key),
        put: async (entries) => {
          for (const [key, value] of Object.entries(entries))
            kept.set(key, value);
        },
        delete: async (keys) => {
          for (const key of keys) kept.delete(key);
          return keys.length;
        },
        list: async ({ prefix }) =>
          new Map([...kept].filter(([key]) => key.startsWith(prefix))),
      },
      acceptWebSocket: () => undefined,
      getWebSockets: () => [],
    },
    ENV
  );
}

const post = (path: string, body?: unknown) =>
  new Request(`https://hub.internal${path}`, {
    method: 'POST',
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

test('telemetry is kept as it arrives and reaches the archive once a minute, in one document', async () => {
  const written = archiveRequests();
  const hub = hubWithStorage();
  const send = async (name: string) =>
    (
      await hub.fetch(
        post('/__telemetry/batch?signal=traces', { resourceSpans: [{ name }] })
      )
    ).status;
  expect(await send('one')).toBe(200);
  expect(await send('two')).toBe(200);
  expect(written).toEqual([]);
  expect((await hub.fetch(post('/__metrics/flush'))).status).toBe(204);
  expect(await send('three')).toBe(200);
  expect((await hub.fetch(post('/__metrics/flush'))).status).toBe(204);
  expect(written).toHaveLength(2);
  expect(new Set(written).size).toBe(1);
  expect(written[0]).toMatch(
    /^PUT \/objects\/.*telemetry\/prd\/traces\/\d{4}\/\d{2}\/\d{2}\/\d{2}\/\d{13}-[\w-]+\.json$/
  );
});
