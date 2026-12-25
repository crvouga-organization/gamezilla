import {
  createHarnessClock,
  type HarnessClock,
} from '@platform/clock-shared/harness-clock';
import type { HttpClient } from '@platform/http-client-shared/types';
import { createAuthApp } from '@platform/sign-in-inhouse-server/create-auth-app';
import { reconcileIdpSqlite } from '@platform/sign-in-inhouse-server/reconcile-idp-sqlite';
import { SYNTHETIC_MONITOR_CODE_PATH } from '@platform/sign-in-inhouse-shared/synthetic-monitor';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import { Hono } from 'hono';
import { stringFieldOf } from './json-body';

export const API = 'https://api.example.test';
const WEB = 'https://web.example.test';
export const PREFIX = '/api';
const SECRET = 'auth-system-secret-0123456789abcdef';
export const TOKEN = 'synthetic-monitor-token-0123456789abcdef';
export const CALLBACK = `${WEB}/sso-callback`;
const START_MS = 1_767_225_600_000;

type Booted = {
  readonly http: HttpClient;
  readonly sql: SqlClientImplEmulatesSqlite;
  readonly clock: HarnessClock;
};

export async function boot(token: string | null): Promise<Booted> {
  const sql = SqlClientImplEmulatesSqlite.open({ seed: 1 });
  await reconcileIdpSqlite(sql);
  let nextId = 0;
  const { clock } = createHarnessClock({ startMs: START_MS });
  const authApp = createAuthApp({
    getSql: () => sql,
    clock,
    createId: () => `id-${(nextId += 1)}`,
    http: { fetch: () => Promise.reject(new Error('no egress in this test')) },
    secret: SECRET,
    baseURL: API,
    publicPathPrefix: PREFIX,
    trustedOrigins: [API, WEB],
    providers: {},
    ...(token === null ? {} : { syntheticMonitor: { token } }),
  });
  const app = new Hono().route(PREFIX, authApp);
  return {
    sql,
    clock,
    http: { fetch: async (input, init) => app.request(input, init) },
  };
}

export function postCode(
  booted: Booted,
  bearer: string | null,
  callbackUrl: string
): Promise<Response> {
  return booted.http.fetch(`${API}${PREFIX}${SYNTHETIC_MONITOR_CODE_PATH}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(bearer === null ? {} : { authorization: `Bearer ${bearer}` }),
    },
    body: JSON.stringify({ callbackUrl }),
  });
}

export async function exchange(booted: Booted, redirectUrl: string) {
  const code = new URL(redirectUrl).searchParams.get('code') ?? '';
  return booted.http.fetch(`${API}${PREFIX}/auth/session`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code }),
  });
}

export type MonitorSignIn = {
  readonly redirectUrl: string;
  readonly continuationToken: string;
};

export function monitorSignInOf(body: unknown): MonitorSignIn {
  return {
    redirectUrl: stringFieldOf(body, 'redirectUrl'),
    continuationToken: stringFieldOf(body, 'continuationToken'),
  };
}

export async function monitorUserRows(booted: Booted): Promise<number> {
  const rows = await booted.sql.query(sql<{ n: number }>`
    SELECT COUNT(*) AS n FROM idp_users WHERE id LIKE ${'synthetic-monitor:%'}
  `);
  return Number(rows[0]?.n ?? 0);
}
