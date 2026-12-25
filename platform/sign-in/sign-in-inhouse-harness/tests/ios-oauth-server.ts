// @io-wall-ok network clock

import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createAuthApp } from '@platform/sign-in-inhouse-server/create-auth-app';
import { googleEndpointsFor } from '@platform/sign-in-inhouse-server/inhouse-auth-config';
import { reconcileIdpSqlite } from '@platform/sign-in-inhouse-server/reconcile-idp-sqlite';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { ALICE_EMAIL, simulatedGoogle } from './simulated-google';

const origin = 'https://127.0.0.1:18443';
const clientId = 'simulator.apps.googleusercontent.com';
const clientSecret = 'simulator-fixture';
const { clock } = createHarnessClock({ startMs: Date.now() });
const sql = SqlClientImplEmulatesSqlite.open({ seed: 41 });
await reconcileIdpSqlite(sql);
const google = simulatedGoogle({
  origin,
  clientId,
  clientSecret,
  clock,
  redirectUris: [origin + '/api/auth/callback/google'],
});
const [scheme, cert, key] = process.argv.slice(2);
if (!scheme || !cert || !key)
  throw new Error('Expected scheme and simulator TLS files');
const session = { id: 0, exchanged: false, verified: false, accountId: '' };
const app = new Hono();
app.use(
  '*',
  cors({
    origin: 'capacitor://localhost',
    credentials: true,
    exposeHeaders: ['set-auth-token'],
  })
);
const target: { position: number[] } = { position: [] };
app.post('/google-target', async (c) => {
  const point: unknown = await c.req.json();
  if (
    !Array.isArray(point) ||
    point.length !== 2 ||
    !point.every(
      (n: unknown): n is number => typeof n === 'number' && n > 0 && n < 1
    )
  )
    return c.body(null, 400);
  target.position = point;
  return c.body(null, 204);
});
app.get('/google-target', (c) => {
  c.header('Cache-Control', 'no-store');
  return c.json(target.position);
});
app.get('/api/health', (c) => c.json({ status: 'ok' }));
app.route(
  '/api',
  createAuthApp({
    getSql: () => sql,
    clock,
    createId: () => 'sim-' + String(++session.id),
    secret: 'local-simulator-auth-secret-0123456789',
    baseURL: origin,
    publicPathPrefix: '/api',
    trustedOrigins: [scheme + '://'],
    providers: {
      google: { clientId, clientSecret, endpoints: googleEndpointsFor(origin) },
    },
    http: { fetch: (input, init) => google(new Request(input, init)) },
  })
);
app.post('/api/identity/anon/ensure', async (c) => {
  const { userId } = await c.req.json<{ userId?: string }>();
  if (typeof userId !== 'string' || !userId) return c.body(null, 400);
  session.accountId = userId;
  return c.json({ userId, isAnon: true });
});
app.post('/api/identity/refresh', async (c) => {
  const authorization = c.req.header('authorization');
  if (!authorization || !session.exchanged) return c.body(null, 401);
  const check = await app.request(origin + '/api/auth/session', {
    headers: { authorization },
  });
  if (!check.ok || !(await check.text()).includes(ALICE_EMAIL))
    return c.body(null, 401);
  session.verified = true;
  return c.json({
    accountId: session.accountId || '00000000-0000-4000-8000-000000000041',
  });
});
app.all('*', (c) => google(c.req.raw));
Bun.serve({
  hostname: '127.0.0.1',
  port: 18443,
  tls: { cert: Bun.file(cert), key: Bun.file(key) },
  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (/^\/trace\/(ready|error|rejection|click-google)$/.test(path)) {
      process.stdout.write(path + '\n');
      return new Response(null, { status: 204 });
    }
    if (path === '/verified')
      return new Response(null, { status: session.verified ? 204 : 409 });
    const response = await app.fetch(request);
    if (
      path === '/api/auth/session' &&
      response.ok &&
      request.method === 'POST'
    ) {
      session.exchanged = (await response.clone().text()).includes(ALICE_EMAIL);
    }
    if (
      [
        '/api/health',
        '/api/identity/refresh',
        '/api/identity/anon/ensure',
        '/o/oauth2/v2/auth',
        '/interaction',
      ].includes(path) ||
      path.startsWith('/api/auth/')
    )
      process.stdout.write(
        [request.method, path, response.status].join(' ') + '\n'
      );
    return response;
  },
});
