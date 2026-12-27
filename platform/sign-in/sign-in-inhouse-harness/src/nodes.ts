import type { HttpClient } from '@platform/http-client-shared/types';
import { createAuthServerAdapter } from '@platform/sign-in-inhouse-server/create-auth-server-adapter';
import { createEmailInboxEmulator } from '@platform/sign-in-inhouse-server/email-inbox-emulator';
import { reconcileIdpPostgres } from '@platform/sign-in-inhouse-server/reconcile-idp-postgres';
import { reconcileIdpSqlite } from '@platform/sign-in-inhouse-server/reconcile-idp-sqlite';
import { SqlClientImplEmulatesPostgres } from '@platform/sql-client-postgres-server/impl-emulates-postgres';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { createPostgresDbScope } from '@platform/sql-client-shared/postgres-db-scope';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import type { FaultRecorder } from '@platform/test-runtime-shared/fault-sites';
import type {
  Ports,
  Session,
} from '@platform/test-runtime-shared/runtime-types';
import type { Hono } from 'hono';
import { APPLE_CLIENT_ID } from './provider-settings';
import type { AuthIdps } from './providers';
import { idpForUrl, startIdpNodes } from './providers';
import {
  AUTH_SYSTEM_BASE_URL,
  AUTH_SYSTEM_PATH_PREFIX,
  AUTH_SYSTEM_SECRET,
  buildExampleApp,
  exampleAppServes,
} from './relying-party';
import type { AuthFabric, AuthStore } from './types';

function openSql(fabric: AuthFabric, seed: number): SqlClient {
  return fabric === 'emulates-sqlite'
    ? SqlClientImplEmulatesSqlite.open({ seed })
    : SqlClientImplEmulatesPostgres.open({ seed });
}

export async function migrateAuthSchema(
  fabric: AuthFabric,
  sqlClient: SqlClient
): Promise<void> {
  if (fabric === 'emulates-sqlite') {
    await reconcileIdpSqlite(sqlClient);
    return;
  }
  await reconcileIdpPostgres(sqlClient, {
    dbScope: createPostgresDbScope('public'),
    skipAdvisoryLock: true,
    alreadyInTransaction: false,
  });
}

type AppHost = {
  app: Hono | null;
  egress: HttpClient | null;
  mailless: Promise<Hono> | null;
};

type AppRoute = {
  readonly host: AppHost;
  readonly sql: SqlClient;
  readonly ports: Ports;
  readonly mail: { available: boolean };
};

async function serveApp(
  route: AppRoute,
  url: string,
  init?: RequestInit
): Promise<Response> {
  const { app, egress } = route.host;
  if (app === null || egress === null) {
    throw new Error('auth app is not up yet');
  }
  if (route.mail.available) return await app.request(url, init);
  const mailless = (route.host.mailless ??= buildExampleApp(
    route.sql,
    route.ports,
    egress,
    null
  ));
  return await (await mailless).request(url, init);
}

function egressVia(idps: AuthIdps): HttpClient {
  return {
    async fetch(input, init) {
      const url = String(input);
      const idp = idpForUrl(idps, url);
      if (idp === null) return new Response('not found', { status: 404 });
      return await idp.fetch(new Request(url, init));
    },
  };
}

type Serve = (url: string, init?: RequestInit) => Promise<Response>;

export type StoreOptions = {
  readonly fabric: AuthFabric;
  readonly faults?: FaultRecorder;
  readonly servedSql?: (sql: SqlClient) => SqlClient;
  readonly arriving?: (serve: Serve) => Serve;
};

export async function startStore(
  session: Session,
  opts: StoreOptions
): Promise<AuthStore> {
  const { ports } = session;
  const seed = Math.floor(ports.rng.fork('sql').next() * 0xffffffff) || 1;
  const sql = openSql(opts.fabric, seed);
  session.onDispose(() => sql.disconnect());
  await migrateAuthSchema(opts.fabric, sql);
  const inbox = createEmailInboxEmulator({ accepts: exampleAppServes });
  const mail = { available: true };
  const host: AppHost = { app: null, egress: null, mailless: null };
  const served = opts.servedSql?.(sql) ?? sql;
  const route: AppRoute = { host, sql: served, ports, mail };
  const serve: Serve = async (url, init) => await serveApp(route, url, init);
  const toApp = opts.arriving?.(serve) ?? serve;
  const idps = await startIdpNodes({
    ports,
    faults: opts.faults,
    egress: {
      fetch: (input, init) => toApp(String(input), init),
    },
  });
  const wire = async (url: string, init?: RequestInit): Promise<Response> => {
    const idp = idpForUrl(idps, url);
    return idp === null
      ? await toApp(url, init)
      : await idp.fetch(new Request(url, init));
  };
  const egress = egressVia(idps);
  host.egress = egress;
  const restart = async (): Promise<void> => {
    host.mailless = null;
    host.app = await buildExampleApp(served, ports, egress, inbox.delivery);
  };
  await restart();
  return {
    fabric: opts.fabric,
    sql,
    inbox,
    mail,
    server: createAuthServerAdapter({
      getSql: () => sql,
      clock: ports.clock,
      createId: ports.createId,
      secret: AUTH_SYSTEM_SECRET,
    }),
    idps,
    appleClientId: APPLE_CLIENT_ID,
    fetch: async (path, init) =>
      await wire(
        `${AUTH_SYSTEM_BASE_URL}${AUTH_SYSTEM_PATH_PREFIX}${path}`,
        init
      ),
    wire,
    restart,
  };
}
