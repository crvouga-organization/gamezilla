import '@apps/product-api/worker';
import { runHttpInvocation } from '@platform/http-client-shared/run-http-invocation';
import { createScopedHttpClient } from '@platform/http-client-shared/scoped-http-client';

const http = createScopedHttpClient({
  fetch: async (input) => new Response(String(input)),
});
const first = Promise.withResolvers<void>();
const second = Promise.withResolvers<void>();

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
first.resolve();
const token = await a;
second.resolve();
const userinfo = await b;
process.stdout.write(JSON.stringify({ token, userinfo }));
