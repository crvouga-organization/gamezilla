import '@apps/product-api-ts/worker';
import { expect, test } from 'bun:test';
import { createScopedHttpClient } from '@pkgs/http-client-shared-ts/scoped-http-client';

test('cold server entry isolates overlapping HTTP owners before lazy product boot', async () => {
  // regression: cold-server-http-scope-overlap
  const http = createScopedHttpClient({
    fetch: () =>
      new Promise((resolve) => {
        resolve(Response.json({ ok: true }));
      }),
  });
  const entered = Promise.withResolvers<undefined>();
  const completed = Promise.withResolvers<undefined>();
  const first = http.run(async () => {
    entered.resolve(undefined);
    await completed.promise;
    const response = await http.fetch('https://collector.example/first');
    expect(await response.json()).toEqual({ ok: true });
  });
  await entered.promise;
  const releaseSecond = Promise.withResolvers<undefined>();
  const second = http.run(async () => {
    await releaseSecond.promise;
    const response = await http.fetch('https://collector.example/second');
    expect(await response.json()).toEqual({ ok: true });
  });
  completed.resolve(undefined);
  await first;
  releaseSecond.resolve(undefined);
  await second;
  await http.run(async () => {
    const response = await http.fetch('https://collector.example/next');
    expect(await response.json()).toEqual({ ok: true });
  });
});
