import { expect, test } from 'bun:test';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { createSyncHttpClient } from '@pkgs/sync-engine-client-ts/sync-http-client';

const mutation = {
  id: 'write',
  name: 'save',
  args: '{}',
  clientId: 'device-1',
  seq: 1,
  createdAt: '2026-10-30T00:00:00.000Z',
  originTraceparent: null,
};

type Sent = {
  readonly method: string | undefined;
  readonly url: string;
  readonly headers: readonly string[];
};

function clientOver(
  fetchFn: (url: RequestInfo | URL, init?: RequestInit) => Promise<Response>
) {
  const { clock, timers } = createHarnessClock({ startMs: 0 });
  return createSyncHttpClient({
    getBaseUrl: () => 'https://api.test',
    fetchFn,
    auth: {
      getAccountId: () => 'account-1',
      getDeviceId: () => 'device-1',
      getSessionToken: () => 'opaque-token',
    },
    now: clock.now,
    timers,
  });
}

function recordingFetch(sent: Sent[]) {
  return (url: RequestInfo | URL, init?: RequestInit) => {
    const target =
      typeof url === 'string' ? url : url instanceof URL ? url.href : url.url;
    sent.push({
      method: init?.method,
      url: target,
      headers: [...new Headers(init?.headers).keys()].sort(),
    });
    if (init?.method === 'OPTIONS')
      return Promise.resolve(new Response(null, { status: 204 }));
    return Promise.resolve(
      target.endsWith('/api/query')
        ? Response.json({ responses: [{ status: 'not_modified' }] })
        : Response.json({
            ok: true,
            serverTimeMs: 1,
            ackSeq: 1,
            verdicts: [{ mutationId: 'write', status: 'applied' }],
          })
    );
  };
}

test('priming asks the save route for permission with the headers a save will carry', async () => {
  const sent: Sent[] = [];
  const client = clientOver(recordingFetch(sent));

  await client.primeWrites();
  await client.postMutations([mutation]);

  const [prime, save] = sent;
  expect(sent).toHaveLength(2);
  expect(prime?.method).toBe('OPTIONS');
  expect(prime?.url).toBe('https://api.test/api/mutations');
  expect(save?.method).toBe('POST');
  expect(save?.url).toBe(prime?.url);
  const headersTheSaveSends = save?.headers;
  expect(prime?.headers).toEqual(headersTheSaveSends);
});

test('priming never counts as a measured save and never throws', async () => {
  const client = clientOver(() => Promise.reject(new Error('offline')));
  await expect(client.primeWrites()).resolves.toBeUndefined();
});

test('priming asks the load route for permission with the headers a load will carry', async () => {
  const sent: Sent[] = [];
  const client = clientOver(recordingFetch(sent));

  await client.primeReads();
  await client.postQueries([{ name: 'probe', params: {} }]);

  const [prime, load] = sent;
  expect(sent).toHaveLength(2);
  expect(prime?.method).toBe('OPTIONS');
  expect(prime?.url).toBe('https://api.test/api/query');
  expect(load?.method).toBe('POST');
  expect(load?.url).toBe(prime?.url);
  expect(prime?.headers).toEqual(load?.headers ?? []);
});

function expiredJwtAt(expSeconds: number): string {
  const encode = (value: object): string =>
    btoa(JSON.stringify(value))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ exp: expSeconds })}.sig`;
}

test('priming sends OPTIONS immediately without waiting on token renewal for an expired session', async () => {
  const sent: Sent[] = [];
  let freshTokenCalls = 0;
  const { clock, timers } = createHarnessClock({ startMs: 1_000_000 });
  const client = createSyncHttpClient({
    getBaseUrl: () => 'https://api.test',
    fetchFn: recordingFetch(sent),
    auth: {
      getAccountId: () => 'account-1',
      getDeviceId: () => 'device-1',
      getSessionToken: () => expiredJwtAt(1),
    },
    getFreshAuthToken: () => {
      freshTokenCalls += 1;
      return new Promise(() => undefined);
    },
    now: clock.now,
    timers,
  });

  await client.primeReads();
  await client.primeWrites();

  expect(freshTokenCalls).toBe(0);
  expect(sent.map((request) => `${request.method} ${request.url}`)).toEqual([
    'OPTIONS https://api.test/api/query',
    'OPTIONS https://api.test/api/mutations',
  ]);
  expect(sent[0]?.headers).toContain('authorization');
});
