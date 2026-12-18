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
  return async (url: RequestInfo | URL, init?: RequestInit) => {
    sent.push({
      method: init?.method,
      url: String(url),
      headers: [...new Headers(init?.headers).keys()].sort(),
    });
    if (init?.method === 'OPTIONS') return new Response(null, { status: 204 });
    return String(url).endsWith('/api/query')
      ? Response.json({ responses: [{ status: 'not_modified' }] })
      : Response.json({
          ok: true,
          serverTimeMs: 1,
          ackSeq: 1,
          verdicts: [{ mutationId: 'write', status: 'applied' }],
        });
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
  const client = clientOver(async () => {
    throw new Error('offline');
  });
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
