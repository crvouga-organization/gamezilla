import type { MetricSource } from '@platform/observability-archive-shared/metric-archive';
import type { IndexedTraceStore } from '@platform/observability-shared/indexed';
import type { NarrateSpan } from '@platform/observability-shared/narrate';
import type { TimeRange } from '@platform/observability-shared/types';
import { openPgClient } from '@platform/sql-client-postgres-server/connect';
import { createPostgresDbScope } from '@platform/sql-client-shared/postgres-db-scope';
import sql from '@platform/sql-shared/sql';
import {
  loadHangQueries,
  slowestTraceIds,
  slowTraceSources,
  summarizeTraceSpans,
} from './load-trace-diagnostics';
import {
  diagnosticsEnd,
  planetScaleTarget,
  safeLibraryList,
  safeName,
  saveHangQueries,
  secondsBefore,
  summarizeExtensions,
  summarizeIndexMetadata,
  summarizeParameters,
  summarizeTraceHits,
  type TraceQuery,
} from './production-diagnostics';
import { slowTapQueries, summarizeTaps } from './slow-tap-diagnostics';
import {
  recentStorageTraceIds,
  storageQueries,
  storageTraceSources,
  summarizeStorageTrace,
} from './storage-trace-diagnostics';
import { collectTransportAndRoomDiagnostics } from './transport-room-diagnostics';

type DiagnosticsOptions = {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly traces: IndexedTraceStore | null;
  readonly metrics?: MetricSource | null;
  readonly fetch: (url: string, init: RequestInit) => Promise<Response>;
  readonly signal: AbortSignal;
  readonly now: number;
};

function required(options: DiagnosticsOptions, name: string): string {
  const value = options.env[name]?.trim();
  if (!value) throw new Error('Missing diagnostics configuration');
  return value;
}

async function readJson(
  options: DiagnosticsOptions,
  url: string,
  authorization: string
): Promise<unknown> {
  const response = await options.fetch(url, {
    headers: { authorization, accept: 'application/json' },
    redirect: 'error',
    signal: options.signal,
  });
  if (!response.ok) throw new HttpStatusError(response.status);
  return response.json();
}

async function planetScaleDiagnostics(
  options: DiagnosticsOptions,
  endpoint: 'parameters' | 'extensions'
) {
  const target = planetScaleTarget(
    required(options, 'DIAGNOSTICS_PRODUCT_IDENTITY')
  );
  const authorization = `${required(options, 'PLANETSCALE_SERVICE_TOKEN_ID')}:${required(options, 'PLANETSCALE_SERVICE_TOKEN')}`;
  const response = await readJson(
    options,
    `${target}/${endpoint}`,
    authorization
  );
  if (!Array.isArray(response))
    throw new Error('Unexpected PlanetScale response');
  const rows =
    endpoint === 'parameters'
      ? summarizeParameters(response)
      : summarizeExtensions(response);
  return { catalogRows: response.length, reportedRows: rows.length, rows };
}

class HttpStatusError extends Error {
  constructor(readonly status: number) {
    super('Diagnostics HTTP failure');
  }
}

type CatalogDb = Awaited<ReturnType<typeof openPgClient>>['sqlClient'];

async function readSettings(db: CatalogDb) {
  const settings = await db.query(sql<{
    preloaded: string | null;
    pending_restart: boolean;
    in_recovery: boolean;
    compute_query_id: string;
    can_read_all_stats: boolean;
    extension_schema: string | null;
    extension_version: string | null;
  }>`
      SELECT s.setting AS preloaded, s.pending_restart, pg_is_in_recovery() AS in_recovery,
        current_setting('compute_query_id') AS compute_query_id,
        pg_has_role('pg_read_all_stats', 'USAGE') AS can_read_all_stats,
        n.nspname AS extension_schema, e.extversion AS extension_version
      FROM pg_settings s
      LEFT JOIN pg_extension e ON e.extname = 'pg_stat_statements'
      LEFT JOIN pg_namespace n ON n.oid = e.extnamespace
      WHERE s.name = 'shared_preload_libraries'
    `);
  return settings.map((row) => ({
    preload: safeLibraryList(row.preloaded),
    pendingRestart: row.pending_restart,
    inRecovery: row.in_recovery,
    computeQueryId: safeName(row.compute_query_id),
    canReadAllStats: row.can_read_all_stats,
    extensionSchema: safeName(row.extension_schema),
    extensionVersion: /^\d+(\.\d+)*$/.test(row.extension_version ?? '')
      ? row.extension_version
      : null,
  }));
}

async function readIndexes(db: CatalogDb) {
  const indexes = await db.query(sql<{
    table_name: string;
    index_name: string;
    valid: boolean;
    ready: boolean;
    owned_comment: string | null;
    scans: string | null;
    access_method: string;
    is_unique: boolean;
    definition_hash: string;
  }>`
      SELECT t.relname AS table_name, i.relname AS index_name,
        ix.indisvalid AS valid, ix.indisready AS ready,
        left(obj_description(i.oid, 'pg_class'), 4096) AS owned_comment,
        stats.idx_scan::text AS scans, am.amname AS access_method,
        ix.indisunique AS is_unique,
        md5(jsonb_build_array(ix.indkey::text, ix.indnkeyatts, ix.indclass::text,
          ix.indoption::text, ix.indcollation::text, ix.indexprs::text,
          pg_get_expr(ix.indpred, ix.indrelid), am.amname)::text) AS definition_hash
      FROM pg_index ix
      JOIN pg_class i ON i.oid = ix.indexrelid
      JOIN pg_class t ON t.oid = ix.indrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
      JOIN pg_am am ON am.oid = i.relam
      LEFT JOIN pg_stat_user_indexes stats ON stats.indexrelid = i.oid
      WHERE n.nspname = 'public'
        AND (NOT ix.indisvalid OR EXISTS (
          SELECT FROM pg_index owned
          JOIN pg_class owned_class ON owned_class.oid = owned.indexrelid
          WHERE owned.indrelid = t.oid AND starts_with(owned_class.relname, 'autoidx_')
        ))
      ORDER BY ix.indisvalid, t.relname, i.relname
      LIMIT 101
    `);
  return {
    indexLimitReached: indexes.length > 100,
    indexes: indexes.slice(0, 100).map((row) => ({
      table: safeName(row.table_name),
      index: safeName(row.index_name),
      valid: row.valid,
      ready: row.ready,
      metadata: summarizeIndexMetadata(row.index_name, row.owned_comment),
      scans: row.scans,
      accessMethod: safeName(row.access_method),
      unique: row.is_unique,
      definitionHash: row.definition_hash,
    })),
  };
}

function safeBuildSha(value: string | null): string {
  return typeof value === 'string' && /^[0-9a-f]{7,40}$/i.test(value)
    ? value.slice(0, 12)
    : 'unknown';
}

function summarizeRecentBuilds(
  builds: readonly {
    readonly bucket: string;
    readonly build_sha: string | null;
    readonly events: number;
  }[]
) {
  const lastHour = new Map<string, number>();
  const last24h = new Map<string, number>();
  for (const row of builds) {
    const sha = safeBuildSha(row.build_sha);
    last24h.set(sha, (last24h.get(sha) ?? 0) + row.events);
    if (row.bucket === '1h')
      lastHour.set(sha, (lastHour.get(sha) ?? 0) + row.events);
  }
  const top = (m: Map<string, number>) =>
    [...m.entries()]
      .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
      .slice(0, 10)
      .map(([buildSha, events]) => ({ buildSha, events }));
  return { lastHourBuilds: top(lastHour), last24hBuilds: top(last24h) };
}

const HOUR_MS = 3_600_000;

type RecentWindow = { readonly hourAgo: string; readonly dayAgo: string };

function readRecentBuilds(db: CatalogDb, { hourAgo, dayAgo }: RecentWindow) {
  return db.query(sql<{
    bucket: string;
    build_sha: string | null;
    events: number;
  }>`
    SELECT recent.bucket, recent.build_sha, COUNT(*)::int AS events
    FROM (
      SELECT
        CASE WHEN e.created_at >= ${hourAgo} THEN '1h' ELSE '24h_older' END AS bucket,
        e.build_sha
      FROM sync_engine_observability_events AS e
      WHERE e.created_at >= ${dayAgo}
    ) AS recent
    GROUP BY recent.bucket, recent.build_sha
    ORDER BY events DESC
    LIMIT 30
  `);
}

function readRecentSessions(db: CatalogDb, { hourAgo, dayAgo }: RecentWindow) {
  return db.query(sql<{
    actors_24h: number;
    actors_over_60s_24h: number;
    events_24h: number;
    events_over_60s_24h: number;
    actors_1h: number;
    actors_over_60s_1h: number;
    events_1h: number;
    events_over_60s_1h: number;
  }>`
    WITH per_actor AS (
      SELECT
        recent.actor_key,
        COUNT(*)::int AS events,
        MIN(recent.created_at) AS first_at,
        MAX(recent.created_at) AS last_at,
        BOOL_OR(recent.created_at >= ${hourAgo}) AS in_last_hour,
        COUNT(*) FILTER (WHERE recent.created_at >= ${hourAgo})::int AS events_1h
      FROM (
        SELECT
          COALESCE(NULLIF(e.session_id, ''), NULLIF(e.device_id, ''), e.id) AS actor_key,
          e.created_at
        FROM sync_engine_observability_events AS e
        WHERE e.created_at >= ${dayAgo}
      ) AS recent
      GROUP BY recent.actor_key
    ), spans AS (
      SELECT
        per_actor.events,
        per_actor.in_last_hour,
        per_actor.events_1h,
        EXTRACT(EPOCH FROM (per_actor.last_at - per_actor.first_at))::double precision AS span_s
      FROM per_actor
    )
    SELECT
      COUNT(*)::int AS actors_24h,
      COUNT(*) FILTER (WHERE span_s > 60)::int AS actors_over_60s_24h,
      COALESCE(SUM(events), 0)::int AS events_24h,
      COALESCE(SUM(events) FILTER (WHERE span_s > 60), 0)::int AS events_over_60s_24h,
      COUNT(*) FILTER (WHERE in_last_hour)::int AS actors_1h,
      COUNT(*) FILTER (WHERE in_last_hour AND span_s > 60)::int AS actors_over_60s_1h,
      COALESCE(SUM(events_1h), 0)::int AS events_1h,
      COALESCE(SUM(events_1h) FILTER (WHERE span_s > 60), 0)::int AS events_over_60s_1h
    FROM spans
  `);
}

type RecentSessions = Awaited<ReturnType<typeof readRecentSessions>>[number];

function sessionSummary(s: RecentSessions | undefined) {
  if (s === undefined) return null;
  return {
    lastHour: {
      actors: s.actors_1h,
      actorsOver60s: s.actors_over_60s_1h,
      events: s.events_1h,
      eventsOver60s: s.events_over_60s_1h,
    },
    last24h: {
      actors: s.actors_24h,
      actorsOver60s: s.actors_over_60s_24h,
      events: s.events_24h,
      eventsOver60s: s.events_over_60s_24h,
    },
  };
}

async function readRecentSyncActivity(db: CatalogDb, nowMs: number) {
  const window: RecentWindow = {
    hourAgo: new Date(nowMs - HOUR_MS).toISOString(),
    dayAgo: new Date(nowMs - 24 * HOUR_MS).toISOString(),
  };
  const [builds, sessions] = await Promise.all([
    readRecentBuilds(db, window),
    readRecentSessions(db, window),
  ]);
  return {
    ...summarizeRecentBuilds(builds),
    sessions: sessionSummary(sessions[0]),
  };
}

async function databaseDiagnostics(options: DiagnosticsOptions) {
  const opened = await openPgClient({
    connectionString: required(options, 'OBS_READONLY_DATABASE_URL'),
    dbScope: createPostgresDbScope('public'),
    clientOptions: {
      application_name: 'production-diagnostics',
      connectionTimeoutMillis: 8_000,
      query_timeout: 8_000,
    },
  });
  try {
    const settings = await readSettings(opened.sqlClient);
    const indexes = await readIndexes(opened.sqlClient);
    const syncActivity = await readRecentSyncActivity(
      opened.sqlClient,
      options.now
    );
    return { settings, ...indexes, syncActivity };
  } finally {
    await opened.sqlClient.disconnect();
  }
}

function archiveTraces(options: DiagnosticsOptions): IndexedTraceStore {
  if (options.traces === null)
    throw new Error('Missing diagnostics configuration');
  return options.traces;
}

function archiveMetrics(options: DiagnosticsOptions): MetricSource {
  if (options.metrics === undefined || options.metrics === null)
    throw new Error('Missing diagnostics configuration');
  return options.metrics;
}

async function sampleTraces(traces: IndexedTraceStore, query: TraceQuery) {
  let cut = false;
  const refs = await traces.findWhere(query.window, query.filter, {
    onTruncated: () => {
      cut = true;
    },
  });
  return summarizeTraceHits(refs, cut);
}

async function spansOf(
  traces: IndexedTraceStore,
  id: string,
  window: TimeRange
): Promise<readonly NarrateSpan[]> {
  return (await traces.traceIn(id, window))?.spans ?? [];
}

async function saveHangDiagnostics(options: DiagnosticsOptions, end: number) {
  const traces = archiveTraces(options);
  return Promise.all(
    saveHangQueries(end).map(async ({ seconds, condition, ...query }) => ({
      seconds,
      condition,
      ...(await sampleTraces(traces, query)),
    }))
  );
}

async function loadTraceDiagnostics(options: DiagnosticsOptions, end: number) {
  const traces = archiveTraces(options);
  const windows = await Promise.all(
    loadHangQueries(end).map(async ({ source, seconds, ...query }) => ({
      source,
      seconds,
      ...(await sampleTraces(traces, query)),
    }))
  );
  const samples = slowTraceSources.flatMap((source) =>
    slowestTraceIds(
      windows
        .filter((window) => window.source === source)
        .flatMap((window) => window.traces)
    ).map((id) => ({ source, id }))
  );
  const day = secondsBefore(end, 86_400);
  const sampled = await Promise.all(
    samples.map(async ({ source, id }) => ({
      source,
      id,
      ...summarizeTraceSpans(await spansOf(traces, id, day)),
    }))
  );
  return { windows, traces: sampled };
}

async function storageTraceDiagnostics(
  options: DiagnosticsOptions,
  end: number
) {
  const traces = archiveTraces(options);
  const windows = await Promise.all(
    storageQueries(end).map(async ({ source, seconds, ...query }) => ({
      source,
      seconds,
      ...(await sampleTraces(traces, query)),
    }))
  );
  const samples = storageTraceSources.flatMap((source) =>
    recentStorageTraceIds(
      windows.filter((window) => window.source === source)
    ).map((id) => ({ source, id }))
  );
  const day = secondsBefore(end, 86_400);
  const sampled = await Promise.all(
    samples.map(async ({ source, id }) => ({
      source,
      id,
      ...summarizeStorageTrace(await spansOf(traces, id, day)),
    }))
  );
  return { windows, traces: sampled };
}

async function slowTapDiagnostics(options: DiagnosticsOptions, end: number) {
  const traces = archiveTraces(options);
  return Promise.all(
    slowTapQueries(end).map(async ({ source, seconds, ...query }) => {
      const { capped, traces: hits } = await sampleTraces(traces, query);
      const taps = await Promise.all(
        slowestTraceIds(hits).map(async (id) => ({
          id,
          spans: summarizeTaps(await spansOf(traces, id, query.window)),
        }))
      );
      return { source, seconds, capped, found: hits.length, taps };
    })
  );
}

function windowEnd(options: DiagnosticsOptions): number {
  return diagnosticsEnd(
    options.env['DIAGNOSTICS_WINDOW_END'] ?? '',
    options.now
  );
}

async function report(title: string, collect: () => Promise<unknown>) {
  const heading = `## ${title}

`;
  try {
    const result = await collect();
    return {
      ok: true,
      text: [
        heading.trimEnd(),
        '',
        '```json',
        JSON.stringify(result, null, 2),
        '```',
      ].join('\n'),
    };
  } catch (error) {
    const reason =
      error instanceof HttpStatusError
        ? `HTTP ${error.status}`
        : 'collection failed';
    return { ok: false, text: `${heading}${reason}` };
  }
}

export async function collectProductionDiagnostics(
  options: DiagnosticsOptions
) {
  const sections = await Promise.all([
    report('PlanetScale parameters', () =>
      planetScaleDiagnostics(options, 'parameters')
    ),
    report('PlanetScale extensions', () =>
      planetScaleDiagnostics(options, 'extensions')
    ),
    report('Postgres catalog', () => databaseDiagnostics(options)),
    report('Save-hang trace samples', async () => {
      const end = windowEnd(options);
      return {
        endUtc: new Date(end * 1000).toISOString(),
        windows: await saveHangDiagnostics(options, end),
      };
    }),
    report('Slow-load trace samples', async () => {
      const end = windowEnd(options);
      return {
        endUtc: new Date(end * 1000).toISOString(),
        ...(await loadTraceDiagnostics(options, end)),
      };
    }),
    report('Slow-storage trace samples', async () => {
      const end = windowEnd(options);
      return {
        endUtc: new Date(end * 1000).toISOString(),
        ...(await storageTraceDiagnostics(options, end)),
      };
    }),
    report('Slow-tap trace samples', async () => {
      const end = windowEnd(options);
      return {
        endUtc: new Date(end * 1000).toISOString(),
        windows: await slowTapDiagnostics(options, end),
      };
    }),
    report('Sync transport and room usage (24h)', () =>
      collectTransportAndRoomDiagnostics(
        archiveMetrics(options),
        windowEnd(options)
      )
    ),
  ]);
  return {
    text: sections.map((section) => section.text).join('\n\n'),
    ok: sections.every((section) => section.ok),
  };
}
