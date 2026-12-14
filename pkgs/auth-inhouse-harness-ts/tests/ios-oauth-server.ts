// @io-wall-ok filesystem network process clock
import { createAuthApp } from '@pkgs/auth-inhouse-server-ts/create-auth-app';
import { googleEndpointsFor } from '@pkgs/auth-inhouse-server-ts/inhouse-auth-config';
import { reconcileIdpSqlite } from '@pkgs/auth-inhouse-server-ts/reconcile-idp-sqlite';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { SqlClientImplMockingbirdSqlite } from '@pkgs/sql-client-sqlite-root-shared-ts/impl-mockingbird-sqlite';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { ALICE_EMAIL, simulatedGoogle } from './simulated-google';

const origin = 'https://127.0.0.1:18443';
const clientId = 'simulator.apps.googleusercontent.com';
const clientSecret = 'simulator-fixture';
const { clock } = createHarnessClock({ startMs: Date.now() });
const sql = SqlClientImplMockingbirdSqlite.open({ seed: 41 });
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
let id = 0;
const app = new Hono();
app.use(
  '*',
  cors({
    origin: 'capacitor://localhost',
    credentials: true,
    exposeHeaders: ['set-auth-token'],
  })
);
app.get('/api/health', (c) => c.json({ ok: true }));
app.route(
  '/api',
  createAuthApp({
    getSql: () => sql,
    clock,
    createId: () => 'sim-' + String(++id),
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
app.all('*', (c) => google(c.req.raw));
let exchanged = false;
let verified = false;
Bun.serve({
  hostname: '127.0.0.1',
  port: 18443,
  tls: { cert: Bun.file(cert), key: Bun.file(key) },
  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === '/verified')
      return new Response(null, { status: verified ? 204 : 409 });
    const response = await app.fetch(request);
    if (
      path === '/api/auth/session' &&
      response.ok &&
      request.method !== 'OPTIONS'
    ) {
      const body = await response.clone().text();
      if (request.method === 'POST' && body.includes(ALICE_EMAIL))
        exchanged = true;
      if (
        exchanged &&
        request.method === 'GET' &&
        request.headers.has('authorization') &&
        body.includes(ALICE_EMAIL)
      )
        verified = true;
    }
    if (path.startsWith('/api/auth/'))
      process.stdout.write(
        [request.method, path, response.status].join(' ') + '\n'
      );
    return response;
  },
});
