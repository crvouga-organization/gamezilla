import { expect, test } from 'bun:test';
import { runHttpInvocation } from '@pkgs/http-client-shared-ts/run-http-invocation';
import { createScopedHttpClient } from '@pkgs/http-client-shared-ts/scoped-http-client';

function http() {
  return createScopedHttpClient({
    fetch: () =>
      new Promise((resolve) => {
        resolve(Response.json({ ok: true }));
      }),
  });
}

function cancelBody(response: Response) {
  return response.body?.cancel();
}

test('waitUntil response leaks fail the local invocation instead of being swallowed', async () => {
  const client = http();
  await expect(
    runHttpInvocation(client, (waitUntil) => {
      waitUntil(client.fetch('https://collector.example/v1/traces'));
      return Promise.resolve(new Response(null, { status: 204 }));
    })
  ).rejects.toThrow('HTTP response body leak');
});

test('waitUntil errors reject the invocation even when its response was HTTP 200', async () => {
  const client = http();
  await expect(
    runHttpInvocation(client, (waitUntil) => {
      waitUntil(Promise.reject(new Error('collector failed')));
      return Promise.resolve(new Response('ok'));
    })
  ).rejects.toThrow('collector failed');
});

test('background consumption completes before the ownership check', async () => {
  const client = http();
  let consumed = false;
  const response = await runHttpInvocation(client, (waitUntil) => {
    waitUntil(
      client.fetch('https://collector.example/v1/traces').then(async (ack) => {
        await ack.json();
        consumed = true;
        waitUntil(
          client.fetch('https://collector.example/v1/logs').then(cancelBody)
        );
      })
    );
    return Promise.resolve(new Response(null, { status: 204 }));
  });
  expect(response.status).toBe(204);
  expect(consumed).toBe(true);
});
