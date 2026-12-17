import { test } from 'bun:test';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openSqlClientForBoot } from '@apps/product-api-ts/boot-dependencies';
import { createApiSecretStore } from '@libs/app-root-shared-ts/secret-store';
import { appPostgresDbScope } from '@libs/db-shared-ts/scope';
import { migrateCompositionPostgres } from '@libs/harness-ts/migrate-composition';
import { APP } from '@libs/runtime-shared-ts/app-subs';
import { wallClock, wallTimers } from '@pkgs/clock-shared-ts/wall';
import { freePostgresPort } from '@pkgs/postgres-emulates-server-ts/free-port';
import { startEmulatesPostgres } from '@pkgs/postgres-emulates-server-ts/start';
import { SYNC_PROTOCOL_HEADER, SYNC_PROTOCOL_VERSION } from '@pkgs/sync-engine-shared-ts/v2';
import { mountedApi } from './mounted-api.fixture';

const log: { sql: string; t: number; pid: number }[] = [];
const pg = await startEmulatesPostgres({
  port: await freePostgresPort(),
  dataDir: mkdtempSync(join(tmpdir(), 'pg-probe-')),
  onLog: (e) => log.push({ sql: e.sql, t: performance.now(), pid: e.pid }),
});

test('probe', async () => {
  const names = JSON.parse(readFileSync(process.env['PROBE_NAMES']!, 'utf8')) as string[];
  const open = () =>
    openSqlClientForBoot({
      env: {},
      secretStore: createApiSecretStore({}, () => 0),
      databaseUrlOverride: pg.url,
      dbScope: appPostgresDbScope(),
      now: () => performance.now(),
    });
  const m = await open();
  await migrateCompositionPostgres(APP)({ sqlClient: m, now: () => Date.now() } as never);
  await m.disconnect();
  let wave = 0;
  let inFlight = 0;
  const trace: { wave: number; q: string; sql: string; ms: number }[] = [];
  const record = async <T,>(sqlText: string, run: () => Promise<T>) => {
    if (inFlight === 0) wave += 1;
    inFlight += 1;
    const w = wave;
    const s = performance.now();
    try {
      await new Promise((r) => setTimeout(r, 20));
      return await run();
    } finally {
      inFlight -= 1;
      trace.push({ wave: w, q: '', sql: sqlText.replace(/\s+/g, ' ').trim().slice(0, 170), ms: performance.now() - s });
    }
  };
  const wrap = (c: any): any => ({
    ...c,
    query: (q: any) => record(q.sql, () => c.query(q)),
    run: (q: any) => record(q.sql, () => c.run(q)),
    prepare: (q: any) => c.prepare(q),
    transaction: (fn: any, mode: any) => c.transaction((tx: any) => fn(wrap(tx)), mode),
  });
  const server = await mountedApi({
    openSqlClient: async () => wrap(await open()),
    clock: wallClock,
    createId: () => crypto.randomUUID(),
    timers: wallTimers,
  });
  const headers = {
    'content-type': 'application/json',
    'x-anon-id': '11111111-1111-4111-8111-111111111111',
    origin: 'https://api.example.test',
    [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
  };
  const ens = await server.request('/api/identity/anon/ensure', { method: 'POST', headers, body: '{}' });
  console.log('ensure', ens.status, (await ens.text()).slice(0, 200));
  for (let round = 0; round < 2; round++) {
    wave = 0;
    trace.length = 0;
    const s = performance.now();
    const res = await server.request('/api/query', {
      method: 'POST',
      headers,
      body: JSON.stringify({ queries: names.map((name) => ({ name, params: {} })) }),
    });
    const body = (await res.json()) as any;
    console.log('round', round, 'query', res.status, Math.round(performance.now() - s), 'ms waves', wave, 'statements', trace.length);
    console.log(body.responses?.map((r: any, i: number) => (r.status === 'ok' ? '' : names[i] + ':' + r.status)).filter(Boolean).join(' '));
  }
  for (const t of trace.sort((a, b) => a.wave - b.wave)) console.log(t.wave, t.sql);
}, 120_000);
