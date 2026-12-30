import { expect, test } from 'bun:test';
import { readCloudflareErrors } from '@platform/observability-cli-shared/cloudflare-errors';

// regression: platform-termination-missing-from-investigation
test('retained platform failures remain readable without an application trace', async () => {
  const result = await readCloudflareErrors({
    signal: new AbortController().signal,
    accountId: 'account',
    token: 'private-token',
    service: 'example-worker',
    range: { startMs: 1000, endMs: 2000 },
    http: {
      async fetch(input, init) {
        expect(String(input)).toEndWith(
          '/accounts/account/workers/observability/telemetry/query'
        );
        expect(JSON.parse(String(init?.body))).toMatchObject({
          timeframe: { from: 1000, to: 2000 },
          parameters: {
            filters: [
              { value: 'example-worker' },
              { filters: [{}, { key: '$workers.outcome' }, { key: 'level' }] },
            ],
          },
        });
        return Response.json({
          success: true,
          result: {
            events: {
              count: 1,
              events: [
                {
                  timestamp: 1500,
                  $metadata: {
                    id: 'native-event',
                    service: 'example-worker',
                    requestId: 'request',
                    error: 'Memory exceeded ?code=private-code',
                  },
                  $workers: { outcome: 'exceededMemory', eventType: 'alarm' },
                  source: { body: 'private request body' },
                },
              ],
            },
          },
        });
      },
    },
  });
  const text = JSON.stringify(result);
  expect(text).toContain('exceededMemory');
  expect(text).toContain('native-event');
  expect(text).not.toContain('private-code');
  expect(text).not.toContain('private request body');
});

test('a warning the server wrote is readable with its cause and without ids', async () => {
  const result = await readCloudflareErrors({
    signal: new AbortController().signal,
    accountId: 'account',
    token: 'token',
    service: 'example-worker',
    range: { startMs: 1000, endMs: 2000 },
    http: {
      async fetch(_input, init) {
        expect(String(init?.body)).toContain('"warn,error"');
        return Response.json({
          success: true,
          result: {
            events: {
              events: [
                {
                  timestamp: 1500,
                  $metadata: { id: 'logged', message: 'whole private line' },
                  $workers: { outcome: 'ok', eventType: 'websocket' },
                  source: {
                    level: 'warn',
                    name: 'hub',
                    msg: 'positions could not be read',
                    owner: 'private owner',
                    error: {
                      message:
                        'user:0b9f3c52-6d1e-4c8a-9a37-1f2e3d4c5b6a connection lost',
                      stack: 'private stack',
                    },
                  },
                },
              ],
            },
          },
        });
      },
    },
  });
  expect(result.records).toMatchObject([
    {
      eventType: 'websocket',
      diagnostic: {
        'exception.message':
          'hub: positions could not be read: user:[id] connection lost',
      },
    },
  ]);
  expect(JSON.stringify(result)).not.toContain('private');
});

test('denied platform access is reported rather than mistaken for no failures', async () => {
  await expect(
    readCloudflareErrors({
      signal: new AbortController().signal,
      accountId: 'account',
      token: 'token',
      service: 'example',
      range: { startMs: 0, endMs: 1 },
      http: {
        fetch: async () => new Response('private response', { status: 403 }),
      },
    })
  ).rejects.toThrow('HTTP 403');
});
