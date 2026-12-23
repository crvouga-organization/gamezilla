import '@apps/product-api-ts/worker';
import { runHttpInvocation } from '@pkgs/http-client-shared-ts/run-http-invocation';
import { createScopedHttpClient } from '@pkgs/http-client-shared-ts/scoped-http-client';

const http = createScopedHttpClient({
  fetch: (input) =>
    new Promise((resolve) => {
      resolve(
        new Response(
          typeof input === 'string'
            ? input
            : input instanceof URL
              ? input.href
              : input.url
        )
      );
    }),
});
const first = Promise.withResolvers<undefined>();
const second = Promise.withResolvers<undefined>();

async function request(gate: Promise<void>, path: string): Promise<string> {
  const response = await runHttpInvocation(http, async () => {
    await gate;
    const ack = await http.fetch(`https://provider.example/${path}`);
    return new Response(await ack.text());
  });
  return response.text();
}

const a = request(first.promise, 'token');
const b = request(second.promise, 'userinfo');
first.resolve(undefined);
const token = await a;
second.resolve(undefined);
const userinfo = await b;
process.stdout.write(JSON.stringify({ token, userinfo }));
