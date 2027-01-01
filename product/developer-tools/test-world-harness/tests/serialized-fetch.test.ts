import { expect, test } from 'bun:test';
import { createScopedHttpClient } from '@platform/http-client-shared/scoped-http-client';
import sql from '@platform/sql-shared/sql';
import { serializeFetch } from '@product/test-world-harness/fetch';
import { openMemServerSql } from '@product/test-world-harness/sql-backend-mem';

const url = 'https://api.test/api/mutations';

test('an aborted upload releases its caller but draining waits for the transaction', async () => {
  const server = openMemServerSql('upload', { now: () => 1000 });
  const entered = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const controller = new AbortController();
  let mutation: Promise<void> | undefined;
  let committed = false;
  const endpoint = serializeFetch(async () => {
    mutation = server.sqlClient.transaction(async (tx) => {
      entered.resolve();
      await resume.promise;
      await tx.run(sql`INSERT INTO uploads VALUES (1)`);
    });
    await mutation;
    committed = true;
    return new Response(null, { status: 204 });
  });
  try {
    await server.sqlClient.connect();
    await server.sqlClient.run(sql`CREATE TABLE uploads (id INT PRIMARY KEY)`);
    const pending = endpoint.fetch(url, {
      method: 'POST',
      signal: controller.signal,
    });
    await entered.promise;
    controller.abort(new DOMException('device closed', 'AbortError'));
    await expect(pending).rejects.toThrow('device closed');
    const closing = endpoint.drain().then(() => server.disconnect());
    resume.resolve();
    await closing;
    expect(committed).toBe(true);
  } finally {
    resume.resolve();
    await mutation;
    await server.disconnect();
  }
});

test('queued cancellations skip the handler and the next request waits for the first', async () => {
  const entered = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const events: string[] = [];
  const endpoint = serializeFetch(async (request) => {
    const path = new URL(request.url).pathname;
    events.push(path);
    if (path === '/first') {
      entered.resolve();
      await resume.promise;
      events.push(request.signal.aborted ? 'finished after abort' : 'finished');
    }
    return new Response('ok');
  });
  const first = new AbortController();
  const second = new AbortController();
  const active = endpoint.fetch(new URL('/first', url), {
    signal: first.signal,
  });
  await entered.promise;
  const queued = endpoint.fetch(new URL('/second', url), {
    signal: second.signal,
  });
  const last = endpoint.fetch(new URL('/last', url));
  first.abort();
  await expect(active).rejects.toThrow();
  second.abort();
  await expect(queued).rejects.toThrow();
  expect(events).toEqual(['/first']);
  resume.resolve();
  expect(await (await last).text()).toBe('ok');
  await endpoint.drain();
  expect(events).toEqual(['/first', 'finished after abort', '/last']);
});

test('the server finishes reading each response before starting another request', async () => {
  const reading = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const order: string[] = [];
  const endpoint = serializeFetch(async (request) => {
    if (request.url !== url) {
      order.push('next request');
      return new Response('ok');
    }
    return new Response(
      new ReadableStream(
        {
          async pull(controller) {
            reading.resolve();
            await resume.promise;
            order.push('body read');
            controller.close();
          },
        },
        { highWaterMark: 0 }
      )
    );
  });
  const first = endpoint.fetch(url);
  await reading.promise;
  const next = endpoint.fetch(new URL('/next', url));
  resume.resolve();
  await Promise.all([first, next]);
  expect(order).toEqual(['body read', 'next request']);
});

test('a harness HTTP scope failure still reaches the caller', async () => {
  const http = createScopedHttpClient({
    fetch: async () => new Response('unread'),
  });
  const endpoint = serializeFetch(async () => {
    await http.fetch('https://provider.test/');
    return new Response('ok');
  }, http.run);
  await expect(endpoint.fetch(url)).rejects.toThrow('HTTP response body leak');
});
