import { expect, test } from 'bun:test';
import { actorEntry, installActorHost } from '@platform/actor-shared/actor';
import { localPorts } from '@platform/actor-shared/actor-protocol';
import { browserSyncFetch, syncPost } from '@platform/browser-client/sync-post';

const queryUrl = 'https://example.test/api/query';
const url = 'https://example.test/api/mutations';
const init = {
  method: 'POST',
  headers: { 'x-sync-protocol': '2', traceparent: 'parent' },
  body: '{"mutations":[]}',
};

function setup(send: Parameters<typeof syncPost>[0]) {
  const direct: unknown[] = [];
  let opened = 0;
  const ready = Promise.withResolvers<void>();
  const actor = actorEntry(syncPost(send));
  const uninstall = installActorHost(() => {
    opened++;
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
    opened: () => opened,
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
    if (options?.body === 'unrelated') return Response.json('remote');
    options?.signal?.addEventListener('abort', () => cancelled.resolve());
    started.resolve();
    await cancelled.promise;
    return new Response(null, { status: 204 });
  });
  await fixture.warm();
  const controller = new AbortController();
  const pending = fixture.send(url, { ...init, signal: controller.signal });
  await started.promise;
  expect(
    await (await fixture.send(url, { ...init, body: 'unrelated' })).json()
  ).toBe('remote');
  expect(fixture.direct).toEqual([url]);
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

test('one warm sync actor runs independent posts, caps concurrency and skips cancelled queued reads', async () => {
  const release = Promise.withResolvers<void>();
  const active = Promise.withResolvers<void>();
  const seen: string[] = [];
  using fixture = setup(async (_input, options) => {
    const id = String(options?.body);
    seen.push(id);
    if (seen.length === 6) active.resolve();
    await release.promise;
    return Response.json(id);
  });
  await fixture.prepare();
  const pending = Array.from({ length: 6 }, (_, i) =>
    fixture.send(queryUrl, { ...init, body: String(i) })
  );
  await active.promise;
  const controller = new AbortController();
  const cancelled = fixture.send(queryUrl, {
    ...init,
    body: 'cancelled',
    signal: controller.signal,
  });
  const seventh = fixture.send(url, { ...init, body: 'write' });
  controller.abort();
  await expect(cancelled).rejects.toThrow();
  expect(seen).toHaveLength(6);
  release.resolve();
  await Promise.all(pending);
  expect(await (await seventh).json()).toBe('write');
  expect(seen).toEqual(['0', '1', '2', '3', '4', '5', 'write']);
  expect(fixture.direct).toEqual([]);
  expect(fixture.opened()).toBe(1);
});

test('concurrent replies retain per-request credentials and are correlated out of order', async () => {
  const release = Promise.withResolvers<void>();
  using fixture = setup(async (_input, options) => {
    const tag = new Headers(options?.headers).get('authorization');
    if (tag === 'first') await release.promise;
    return Response.json(tag);
  });
  await fixture.prepare();
  const post = (tag: string) =>
    fixture.send(queryUrl, {
      ...init,
      headers: { ...init.headers, authorization: tag },
    });
  const first = post('first');
  const second = post('second');
  expect(await (await second).json()).toBe('second');
  release.resolve();
  expect(await (await first).json()).toBe('first');
  expect(fixture.direct).toEqual([]);
});

test('unsupported actor host falls back direct without retrying', async () => {
  const direct: unknown[] = [];
  const uninstall = installActorHost(() => null);
  try {
    const service = browserSyncFetch(async (input) => {
      direct.push(input);
      return Response.json('direct');
    });
    await service.warm();
    expect(await (await service.fetch(url, init)).json()).toBe('direct');
    expect(direct).toEqual([url]);
    service.dispose();
  } finally {
    uninstall();
  }
});
