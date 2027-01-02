#!/usr/bin/env bun
// @io-wall-ok process environment

import { resolve } from 'node:path';
import { wallClock } from '@platform/clock-shared/wall';
import { wallTimeoutSignal } from '@platform/clock-shared/wall-timers';
import { globalHttpFetch } from '@platform/http-client-shared/global';
import { createNodeFsObjectStore } from '@platform/object-store-node-fs-server/impl-node-fs';
import { wallNodeFs } from '@platform/object-store-node-fs-server/wall-node-fs';
import type { MetricSource } from '@platform/observability-archive-shared/metric-archive';
import type { ArchiveTraceStore } from '@platform/observability-cli-shared/archive-traces';
import { parseArgs } from '@platform/observability-cli-shared/args';
import { runCommand } from '@platform/observability-cli-shared/commands';
import {
  peopleByEmail,
  peopleByName,
} from '@platform/observability-cli-shared/person-directory';
import { discoverLatestLocalTraceSource } from '@platform/observability-cli-shared/source-discovery';
import { SqlMutationTraceIndex } from '@platform/observability-cli-shared/sql-mutation-trace-index';
import { SqlPgStatsSource } from '@platform/observability-cli-shared/sql-pg-stats';
import { LookupIdentityResolver } from '@platform/observability-shared/identity-resolver';
import { LocalExplorerTraceStore } from '@platform/observability-shared/local-explorer';
import { NdjsonTraceStore } from '@platform/observability-shared/ndjson';
import type { PgStatsSource } from '@platform/observability-shared/pg-stats';
import type { TraceStore } from '@platform/observability-shared/types';
import { openPgClient } from '@platform/sql-client-postgres-server/connect';
import { createPostgresDbScope } from '@platform/sql-client-shared/postgres-db-scope';
import sql from '@platform/sql-shared/sql';

import { platformCommand } from './platform-command';
import { collectProductionDiagnostics } from './production-diagnostics-io';
import {
  type ProductionArchive,
  productionMetricSource,
  productionTraceStore,
  SourceUnavailable,
} from './production-source';

const REQUEST_TIMEOUT_MS = 15_000;

export type { ProductionArchive };

const REPO_ROOT = resolve(import.meta.dir, '../../../..');

export type ObsCliDeps = {
  readonly production?: () => ProductionArchive;
};

async function main(deps: ObsCliDeps): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (args.command === 'platform') {
    const result = await platformCommand(args, {
      http: { fetch: globalHttpFetch },
      nowMs: wallClock.now(),
      accountId: process.env['CLOUDFLARE_ACCOUNT_ID'],
      token: process.env['CLOUDFLARE_API_TOKEN'],
      signal: wallTimeoutSignal(REQUEST_TIMEOUT_MS),
    });
    process.stdout.write(`${result.text}\n`);
    process.exitCode = result.code;
    return;
  }
  const sourceFlag = args.flags['source'];
  const requested =
    typeof sourceFlag === 'string' ? sourceFlag : '.observability';
  const store = await openStore(
    deps,
    requested,
    typeof sourceFlag === 'string'
  );
  if (store === null) return;
  const database = await openReadOnlyDatabase();
  try {
    const result = await runCommand(
      {
        store,
        nowMs: wallClock.now(),
        ...(database === null
          ? {}
          : {
              identityResolver: database.identityResolver,
              mutationTraceIndex: database.mutationTraceIndex,
              pgStats: database.pgStats,
            }),
      },
      args
    );
    process.stdout.write(`${result.text}\n`);
    process.exitCode = result.code;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(
      `obs/v1\nsource: ${store.source}\nstore unreachable: ${message}\nnext: verify --source and read-only credentials\n`
    );
    process.exitCode = 3;
  } finally {
    await database?.disconnect();
  }
}

type IdentityRow = { readonly id: string };

async function openReadOnlyDatabase(): Promise<{
  readonly disconnect: () => Promise<void>;
  readonly identityResolver: LookupIdentityResolver;
  readonly mutationTraceIndex: SqlMutationTraceIndex;
  readonly pgStats: PgStatsSource;
} | null> {
  const connectionString = process.env['OBS_READONLY_DATABASE_URL'];
  if (connectionString === undefined) return null;
  const opened = await openPgClient({
    connectionString,
    dbScope: createPostgresDbScope(
      process.env['OBS_DATABASE_SCHEMA'] ?? 'public'
    ),
    clientOptions: { application_name: 'obs-read-only' },
  });
  return {
    disconnect: () => opened.sqlClient.disconnect(),
    mutationTraceIndex: new SqlMutationTraceIndex(opened.sqlClient),
    pgStats: new SqlPgStatsSource(opened.sqlClient),
    identityResolver: new LookupIdentityResolver({
      async byUsername(value) {
        const rows = await opened.sqlClient.query(sql<IdentityRow>`
          SELECT id
          FROM profile
          WHERE username_norm = ${value}
            AND deleted_at IS NULL
          LIMIT 1
        `);
        return rows[0]?.id ?? null;
      },
      byEmail: peopleByEmail(opened.sqlClient),
      byName: peopleByName(opened.sqlClient),
    }),
  };
}

async function openStore(
  deps: ObsCliDeps,
  requested: string,
  explicit: boolean
): Promise<TraceStore | null> {
  try {
    return await createStore(deps, requested, explicit);
  } catch (error) {
    if (!(error instanceof SourceUnavailable)) throw error;
    process.stderr.write(
      `obs/v1\nsource: ${requested}\nstore unavailable: ${error.message}\n`
    );
    process.exitCode = 3;
    return null;
  }
}

function productionTraces(deps: ObsCliDeps): ArchiveTraceStore {
  return productionTraceStore(deps.production?.(), wallClock.now);
}

async function createStore(
  deps: ObsCliDeps,
  requested: string,
  explicit: boolean
): Promise<TraceStore> {
  if (requested === 'prod') return productionTraces(deps);
  if (!explicit && requested === '.observability') {
    const artifacts = nodeStore(resolve(REPO_ROOT, requested));
    const discovered = await discoverLatestLocalTraceSource(
      nodeStore(resolve(REPO_ROOT, '.cache/localhost-stack'))
    );
    if (discovered !== null) {
      const source = resolve(discovered.path);
      return new NdjsonTraceStore(nodeStore(source), source);
    }
    return new NdjsonTraceStore(artifacts, resolve(REPO_ROOT, requested));
  }
  if (requested === 'local-explorer') {
    const url =
      process.env['OBS_LOCAL_EXPLORER_URL'] ?? 'http://127.0.0.1:8787';
    return new LocalExplorerTraceStore(url, globalHttpFetch);
  }
  const source = resolve(requested);
  return new NdjsonTraceStore(nodeStore(source), source);
}

function nodeStore(rootDir: string) {
  return createNodeFsObjectStore({
    rootDir,
    fs: wallNodeFs(),
    layout: 'tree',
  });
}

function diagnosticsArchive(deps: ObsCliDeps): {
  readonly traces: ArchiveTraceStore | null;
  readonly metrics: MetricSource | null;
} {
  try {
    const archive = deps.production?.();
    return {
      traces: productionTraceStore(archive, wallClock.now),
      metrics: productionMetricSource(archive, wallClock.now),
    };
  } catch (error) {
    if (!(error instanceof SourceUnavailable)) throw error;
    process.stderr.write(`production-diagnostics: ${error.message}\n`);
    return { traces: null, metrics: null };
  }
}

export async function runObsCli(deps: ObsCliDeps): Promise<void> {
  if (
    process.argv[2] === 'production-diagnostics' &&
    process.argv.length === 3
  ) {
    const archive = diagnosticsArchive(deps);
    const result = await collectProductionDiagnostics({
      env: process.env,
      traces: archive.traces,
      metrics: archive.metrics,
      fetch: globalHttpFetch,
      now: wallClock.now(),
      signal: wallTimeoutSignal(REQUEST_TIMEOUT_MS),
    });
    process.stdout.write(`${result.text}\n`);
    process.exitCode = result.ok ? 0 : 1;
    return;
  }
  await main(deps);
}

if (import.meta.main) await runObsCli({});
