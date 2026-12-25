import { expect, test } from 'bun:test';
import {
  backgroundWork,
  newestTrailAgeMs,
  signedInRequests,
  trailEnvironmentSources,
  trailEnvironments,
  unknownEnvironments,
} from '@product/infra-observability-server/trail-probes';
import {
  type ArchivedSpan,
  archiveSpans,
  attribute,
  memoryStore,
} from './memory-archive';

const NOW = Date.parse('2026-10-21T08:00:00.000Z');
const WINDOW = { nowMs: NOW, lookbackMs: 10 * 60_000 };

function traceId(index: number): string {
  return index.toString(16).padStart(32, '0');
}

async function archiveOf(
  spans: readonly ArchivedSpan[],
  resource = [attribute('deployment.environment.name', 'prd')],
  environment = 'prd'
) {
  const store = memoryStore();
  await archiveSpans(store, {
    environment,
    resource,
    spans,
    atMs: NOW - 5_000,
    id: 'batch',
  });
  return { store, environment: 'prd' };
}

function drain(index: number, atMs: number, error = false): ArchivedSpan {
  return {
    traceId: traceId(index),
    spanId: index.toString(16).padStart(16, '0'),
    name: 'outbox.drain',
    atMs,
    error,
  };
}

test('the trail is as old as the newest scheduled drain of the environment', async () => {
  const archive = await archiveOf([
    drain(1, NOW - 90_000),
    drain(2, NOW - 30_000),
    { ...drain(3, NOW - 10_000), name: 'worker.fetch' },
  ]);
  expect(await newestTrailAgeMs(archive, WINDOW)).toBe(30_000);
});

test('a trail with nothing in the window has no age, never a fresh one', async () => {
  const archive = await archiveOf([drain(1, NOW - 20 * 60_000)]);
  expect(await newestTrailAgeMs(archive, WINDOW)).toBeNull();
});

test('only the hours of the window are listed, and only this environment', async () => {
  const archive = await archiveOf([drain(1, NOW - 30_000)]);
  await newestTrailAgeMs(archive, WINDOW);
  expect(archive.store.listed).toEqual([
    'telemetry/prd/traces/2026/10/21/07/',
    'telemetry/prd/traces/2026/10/21/08/',
  ]);
});

test('an unreadable trail is an error, not an empty one', async () => {
  const store = memoryStore();
  const broken = {
    ...store,
    listKeys: async () => {
      throw new Error('object store answered 403');
    },
  };
  await expect(
    newestTrailAgeMs({ store: broken, environment: 'prd' }, WINDOW)
  ).rejects.toThrow('403');
});

test('an environment no deployment owns is named, the probes own are not', async () => {
  const store = memoryStore();
  for (const [index, name] of ['prd', 'prod', 'health-probe', 'dev'].entries())
    await archiveSpans(store, {
      environment: 'prd',
      resource: [attribute('deployment.environment.name', name)],
      spans: [drain(index + 1, NOW - 60_000)],
      atMs: NOW - 5_000,
      id: `e${String(index)}`,
    });
  const found = await trailEnvironments({ store, environment: 'prd' }, WINDOW);
  expect(found).toEqual(['dev', 'health-probe', 'prd', 'prod']);
  expect(unknownEnvironments(found, ['dev', 'prd'])).toEqual(['prod']);
});

function request(
  index: number,
  route: string,
  status: number,
  userId?: string
): ArchivedSpan {
  return {
    traceId: traceId(index),
    spanId: index.toString(16).padStart(16, '0'),
    name: 'http.server.request',
    atMs: NOW - 60_000 + index,
    attributes: [
      attribute('http.route', route),
      attribute('http.response.status_code', status),
      ...(userId === undefined ? [] : [attribute('user.id', userId)]),
    ],
  };
}

test('requests that need an account but name none are counted', async () => {
  const archive = await archiveOf([
    request(1, '/api/query', 200, 'alice'),
    request(2, '/api/mutations', 200, 'bob'),
    request(3, '/api/query', 200, 'carol'),
    request(4, '/api/query', 200),
    request(5, '/api/mutations', 200),
    request(6, '/api/query', 500),
    request(7, '/api/health', 200),
    request(8, '/api/query/extra', 200),
  ]);
  expect(await signedInRequests(archive, WINDOW)).toEqual({
    answered: 5,
    nameless: 2,
  });
});

test('nameless requests are still counted when traffic is heavy', async () => {
  const archive = await archiveOf(
    Array.from({ length: 120 }, (_, index) =>
      request(index + 1, '/api/query', 200, index < 117 ? 'alice' : undefined)
    )
  );
  expect(await signedInRequests(archive, WINDOW)).toEqual({
    answered: 120,
    nameless: 3,
  });
});

test('a drain that mostly fails is counted, so it cannot hide behind quiet traffic', async () => {
  const archive = await archiveOf([
    drain(1, NOW - 60_000, true),
    drain(2, NOW - 50_000, true),
    drain(3, NOW - 40_000),
  ]);
  expect(await backgroundWork(archive, WINDOW)).toEqual({
    runs: 3,
    failed: 2,
  });
});

// regression: unowned-trail-environment-hides-emitter
// regression: unowned-trail-environment-wrong-root
test('an unowned environment identifies its emitting span instead of the trace root', async () => {
  const store = memoryStore();
  const id = traceId(17);
  for (const environment of ['prd', 'local'])
    await archiveSpans(store, {
      environment: 'prd',
      resource: [
        attribute('deployment.environment.name', environment),
        attribute('service.name', environment === 'local' ? 'child' : 'worker'),
        attribute('service.version', 'build123'),
        attribute('service.instance.id', 'instance123'),
      ],
      spans: [
        {
          traceId: id,
          spanId:
            environment === 'local' ? '2222222222222222' : '1111111111111111',
          name: environment === 'local' ? 'child.work' : 'worker.http',
          atMs: NOW - 60_000,
        },
      ],
      atMs: NOW - 5_000,
      id: environment,
    });
  expect(
    await trailEnvironmentSources(
      { store, environment: 'prd' },
      { ...WINDOW, claimed: 'local' }
    )
  ).toEqual([
    {
      traceId: id,
      service: 'child',
      operation: 'child.work',
      version: 'build123',
      instance: 'instance123',
    },
  ]);
});
