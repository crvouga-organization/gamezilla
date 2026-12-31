import { expect, test } from 'bun:test';
import { workerHandler } from '../src/console-worker';
import { MODULUS, SIGNATURES } from './access-fixture';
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

test('the Cloudflare entry needs its secret and a sign-in, and never calls out without them (regression: factory-console-open-without-a-token)', async () => {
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
  const open = workerHandler(
    { ...env, GITHUB_TOKEN: 'token' },
    host(offline),
    config
  );
  const refused = await call(open, '/api/overview');
  expect(refused.status).toBe(503);
  expect(await refused.json()).toMatchObject({
    error: 'Sign-in is not configured.',
  });
  const bearer = { Authorization: 'Bearer secret' };
  const live = workerHandler(
    { ...env, GITHUB_TOKEN: 'token', CONSOLE_TOKEN: 'secret' },
    host(async (url) => {
      urls.push(url);
      return new Response('[]');
    }),
    config
  );
  expect((await call(live, '/api/overview')).status).toBe(401);
  expect(urls).toEqual([]);
  const overview = await (
    await call(live, '/api/overview', undefined, bearer)
  ).json();
  expect(overview).toMatchObject({
    name: 'owner/repo',
    links: { home: 'https://github.com/owner/repo' },
  });
  expect(
    urls.every((url) => url.startsWith('https://api.github.com/'))
  ).toBeTrue();
});

const ISSUER = 'https://team.example';
const AUDIENCE = 'console-audience';
const encode = (value: object) =>
  Buffer.from(JSON.stringify(value)).toString('base64url');
const key = { kid: 'one', kty: 'RSA', n: MODULUS, e: 'AQAB' };
const assertion = (claims: object, signature: string, alg = 'RS256'): string =>
  `${encode({ alg, kid: 'one' })}.${encode(claims)}.${signature}`;

test('behind edge sign-in, every request needs a current assertion signed for this console', async () => {
  const urls: string[] = [];
  const handle = workerHandler(
    {
      FACTORY_REPO: 'owner/repo',
      GITHUB_TOKEN: 'token',
      ACCESS_ISSUER: ISSUER,
      ACCESS_AUDIENCE: AUDIENCE,
      ASSETS: { fetch: async () => new Response('page') },
    },
    host(async (url) => {
      urls.push(url);
      return new Response(
        url.startsWith(ISSUER) ? JSON.stringify({ keys: [key] }) : '[]'
      );
    }),
    config
  );
  const good = { iss: ISSUER, aud: [AUDIENCE], exp: 60, email: 'a@b.test' };
  const refused = [
    undefined,
    'not-a-token',
    assertion(good, SIGNATURES.expired),
    assertion({ ...good, aud: ['another-app'] }, SIGNATURES.audience),
    assertion({ ...good, iss: 'https://other.example' }, SIGNATURES.issuer),
    assertion({ ...good, exp: 0 }, SIGNATURES.expired),
    assertion(good, SIGNATURES.unsigned, 'none'),
    `${assertion(good, SIGNATURES.good)}.extra`,
  ];
  for (const sent of refused)
    for (const path of ['/', '/api/overview', '/api/health']) {
      const headers = sent ? { 'Cf-Access-Jwt-Assertion': sent } : {};
      const reply = await call(handle, path, undefined, headers);
      expect({ sent, path, status: reply.status }).toEqual({
        sent,
        path,
        status: 403,
      });
    }
  expect(urls.filter((url) => !url.startsWith(ISSUER))).toEqual([]);
  const signedIn = {
    'Cf-Access-Jwt-Assertion': assertion(good, SIGNATURES.good),
  };
  expect(await (await call(handle, '/', undefined, signedIn)).text()).toBe(
    'page'
  );
  const overview = await call(handle, '/api/overview', undefined, signedIn);
  expect(await overview.json()).toMatchObject({ name: 'owner/repo' });
  expect(urls.filter((url) => url.startsWith(ISSUER))).toEqual([
    `${ISSUER}/cdn-cgi/access/certs`,
  ]);
});
