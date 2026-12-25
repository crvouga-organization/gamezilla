import { expect, test } from 'bun:test';
import { actorEntry, installActorHost } from '@platform/actor-shared/actor';
import { localPorts } from '@platform/actor-shared/actor-protocol';
import { browserSyncFetch, syncPost } from '@platform/browser-client/sync-post';

const url = 'https://example.test/api/mutations';
const init = {
  method: 'POST',
  headers: { 'x-sync-protocol': '2', traceparent: 'parent' },
  body: '{"mutations":[]}',
};

function setup(send: Parameters<typeof syncPost>[0]) {
  const direct: unknown[] = [];
  const ready = Promise.withResolvers<void>();
  const actor = actorEntry(syncPost(send));
  const uninstall = installActorHost(() => {
    const [client, worker] = localPorts();
    actor(worker);
    return {
      ...client,
      listen(receive, fail) {
        client.listen((message) => {
          receive(message);
          if (
            message &&
            typeof message === 'object' &&
            'kind' in message &&
            message.kind === 'result'
          )
            ready.resolve();
        }, fail);
      },
    };
  });
  const service = browserSyncFetch(async (input) => {
    direct.push(input);
    return Response.json('direct');
  });
  return {
    direct,
    send: service.fetch,
    prepare() {
      service.warm();
      return ready.promise;
    },
    async warm() {
      await service.fetch(url, init);
      await ready.promise;
    },
    [Symbol.dispose]() {
      service.dispose();
      uninstall();
    },
  };
}

test('cold startup, non-sync calls and explicit fetch options stay direct, warm posts preserve status and bytes', async () => {
  using fixture = setup(async (input, options) => {
    expect(input).toBe(url);
    expect(new Headers(options?.headers).get('traceparent')).toBe('parent');
    expect(options?.body).toBe(init.body);
    return Response.json(
      { reason: 'expired' },
      { status: 401, headers: { 'Retry-After': '5' } }
    );
  });
  await fixture.warm();
  const reply = await fixture.send(url, init);
  expect(reply.status).toBe(401);
  expect(reply.headers.get('retry-after')).toBe('5');
  expect(await reply.json()).toEqual({ reason: 'expired' });
  await fixture.send(url, { ...init, credentials: 'include' });
  await fixture.send(url, { ...init, headers: {} });
  await fixture.send('https://example.test/api/blobs', init);
  expect(fixture.direct).toHaveLength(4);
});

test('loss after sending never retries a mutation in the transport', async () => {
  let writes = 0;
  using fixture = setup(async () => {
    writes++;
    if (writes === 1) throw new Error('lost response');
    return new Response(null, { status: 204 });
  });
  await fixture.warm();
  await expect(fixture.send(url, init)).rejects.toThrow('lost response');
  expect(writes).toBe(1);
  expect(fixture.direct).toEqual([url]);
  expect((await fixture.send(url, init)).status).toBe(204);
  expect(writes).toBe(2);
});

test('an active request can be cancelled without queuing unrelated writes behind it', async () => {
  const started = Promise.withResolvers<void>();
  const cancelled = Promise.withResolvers<void>();
  using fixture = setup(async (_, options) => {
    options?.signal?.addEventListener('abort', () => cancelled.resolve());
    started.resolve();
    await cancelled.promise;
    return new Response(null, { status: 204 });
  });
  await fixture.warm();
  const controller = new AbortController();
  const pending = fixture.send(url, { ...init, signal: controller.signal });
  await started.promise;
  expect(await (await fixture.send(url, init)).json()).toBe('direct');
  controller.abort();
  await expect(pending).rejects.toThrow();
  await cancelled.promise;
});

test('repeated warmup sends no traffic and routes the first eligible POST through the actor', async () => {
  let requests = 0;
  using fixture = setup(async () => {
    requests++;
    return Response.json('remote');
  });
  await Promise.all([fixture.prepare(), fixture.prepare()]);
  expect(requests).toBe(0);
  expect(await (await fixture.send(url, init)).json()).toBe('remote');
  expect(requests).toBe(1);
  expect(fixture.direct).toEqual([]);
});
