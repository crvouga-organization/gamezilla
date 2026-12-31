import { expect, test } from 'bun:test';
import { workerHandler } from '../src/console-worker';
import { config } from './config-fixture';

const call = (
  handle: (request: Request) => Promise<Response>,
  path: string,
  body?: object,
  headers: Record<string, string> = {}
) =>
  handle(
    new Request(`https://console.test${path}`, {
      method: body ? 'POST' : 'GET',
      headers,
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
  );

const host = (send: (url: string) => Promise<Response>) => ({
  send,
  now: () => 0,
  sleep: async () => undefined,
});

test('the Cloudflare entry needs its secret and never calls out without it', async () => {
  const env = {
    FACTORY_REPO: 'owner/repo',
    ASSETS: { fetch: async () => new Response('page') },
  };
  const offline = async (): Promise<Response> => {
    throw new Error('unexpected request');
  };
  const missing = workerHandler(env, host(offline), config);
  const reply = await call(missing, '/api/overview');
  expect(reply.status).toBe(503);
  expect(await call(missing, '/').then((page) => page.text())).toBe('page');
  const urls: string[] = [];
  const live = workerHandler(
    { ...env, GITHUB_TOKEN: 'token' },
    host(async (url) => {
      urls.push(url);
      return new Response('[]');
    }),
    config
  );
  const overview = await (await call(live, '/api/overview')).json();
  expect(overview).toMatchObject({
    name: 'owner/repo',
    links: { home: 'https://github.com/owner/repo' },
  });
  expect(
    urls.every((url) => url.startsWith('https://api.github.com/'))
  ).toBeTrue();
});
