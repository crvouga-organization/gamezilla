#!/usr/bin/env bun
// @io-wall-ok clock timers random network environment
import { writeFileSync } from 'node:fs';
import { assert } from '@platform/assert-shared/singleton';
import { SQL } from 'bun';
import { r2OperationClass } from './cloudflare-usage';
import {
  buildLoadTestQuote,
  HARD_BUDGET_CAP_USD,
  type LoadTestQuote,
} from './m3-load-test-quote';

const GRAPHQL_URL = 'https://api.cloudflare.com/client/v4/graphql';
const TEST_SUFFIX = 'm3-load-test';
const MAX_ACTION_DELAY_MS = 2_000;
const REQUEST_TIMEOUT_MS = 15_000;

export type ActionMeasurement = {
  readonly action: string;
  readonly count: number;
  readonly errors: number;
  readonly httpRequests: number;
  readonly bytesSent: number;
  readonly bytesReceived: number;
  readonly latenciesMs: readonly number[];
};

export type WindowCloudflareMeters = {
  readonly workerRequests: number;
  readonly workerCpuMs: number;
  readonly objectRequests: number;
  readonly objectGbSeconds: number;
  readonly objectRowsRead: number;
  readonly objectRowsWritten: number;
  readonly r2ClassAOps: number;
  readonly r2ClassBOps: number;
};

export type DatabaseMeters = {
  readonly statementsTotal: number;
  readonly rowsReturnedTotal: number;
  readonly databaseBytes: number;
};

export type LoadTestReport = {
  readonly apiOrigin: string;
  readonly startedAt: string;
  readonly endedAt: string;
  readonly players: number;
  readonly durationMinutes: number;
  readonly quote: LoadTestQuote;
  readonly actions: readonly ActionMeasurement[];
  readonly cloudflare: WindowCloudflareMeters | null;
  readonly database: DatabaseMeters | null;
};

export function assertTestApiOrigin(origin: string): URL {
  const url = new URL(origin);
  assert.ok(url.protocol === 'https:', 'load test target must use https://');
  assert.ok(
    url.hostname.endsWith('.workers.dev'),
    'load test target must be an ephemeral *.workers.dev hostname'
  );
  assert.ok(
    url.hostname.includes(TEST_SUFFIX),
    `load test target hostname must include ${TEST_SUFFIX}`
  );
  return url;
}

export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)
  );
  return Math.round((sorted[idx] ?? 0) * 100) / 100;
}

type MutableAction = {
  count: number;
  errors: number;
  httpRequests: number;
  bytesSent: number;
  bytesReceived: number;
  latenciesMs: number[];
};

function record(
  buckets: Map<string, MutableAction>,
  action: string,
  sample: {
    readonly ok: boolean;
    readonly bytesSent: number;
    readonly bytesReceived: number;
    readonly latencyMs: number;
  }
): void {
  const existing = buckets.get(action) ?? {
    count: 0,
    errors: 0,
    httpRequests: 0,
    bytesSent: 0,
    bytesReceived: 0,
    latenciesMs: [],
  };
  existing.count += 1;
  existing.httpRequests += 1;
  if (!sample.ok) existing.errors += 1;
  existing.bytesSent += sample.bytesSent;
  existing.bytesReceived += sample.bytesReceived;
  existing.latenciesMs.push(sample.latencyMs);
  buckets.set(action, existing);
}

async function timedFetch(
  url: string,
  init: RequestInit
): Promise<{
  readonly ok: boolean;
  readonly status: number;
  readonly bytesSent: number;
  readonly bytesReceived: number;
  readonly latencyMs: number;
}> {
  const bytesSent =
    typeof init.body === 'string'
      ? Buffer.byteLength(init.body, 'utf8')
      : init.body instanceof Uint8Array
        ? init.body.byteLength
        : 0;
  const start = performance.now();
  try {
    const res = await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const payload = new Uint8Array(await res.arrayBuffer());
    return {
      ok: res.ok,
      status: res.status,
      bytesSent,
      bytesReceived: payload.byteLength,
      latencyMs: performance.now() - start,
    };
  } catch {
    return {
      ok: false,
      status: 0,
      bytesSent,
      bytesReceived: 0,
      latencyMs: performance.now() - start,
    };
  }
}

async function assertEmptyDatabase(readUrl: string): Promise<void> {
  const sql = new SQL(readUrl, {
    connection: {
      default_transaction_read_only: 'on',
      statement_timeout: 15_000,
    },
  });
  try {
    const tables: readonly { readonly table_name: string }[] = await sql.unsafe(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('user', 'users', 'account', 'accounts')`
    );
    for (const row of tables) {
      const quoted = `"${row.table_name.replaceAll('"', '""')}"`;
      const [counts] = await sql.unsafe(
        `SELECT count(*)::int AS total FROM public.${quoted}`
      );
      if (Number(counts?.total ?? 0) > 0)
        throw new Error(
          `refusing to load-test non-empty branch: public.${row.table_name} has ${String(counts?.total)} rows`
        );
    }
  } finally {
    await sql.close();
  }
}

async function readDatabaseMeters(readUrl: string): Promise<DatabaseMeters> {
  const sql = new SQL(readUrl, {
    connection: {
      default_transaction_read_only: 'on',
      statement_timeout: 15_000,
    },
  });
  try {
    const [sizeRow] = await sql.unsafe(
      `SELECT pg_database_size(current_database())::bigint AS bytes`
    );
    const [statRow] = await sql
      .unsafe(
        `SELECT COALESCE(sum(calls), 0)::bigint AS calls, COALESCE(sum(rows), 0)::bigint AS rows FROM pg_stat_statements`
      )
      .catch(() => [{ calls: 0, rows: 0 }]);
    return {
      statementsTotal: Number(statRow?.calls ?? 0),
      rowsReturnedTotal: Number(statRow?.rows ?? 0),
      databaseBytes: Number(sizeRow?.bytes ?? 0),
    };
  } finally {
    await sql.close();
  }
}

async function queryWindowCloudflareMeters(input: {
  readonly accountId: string;
  readonly token: string;
  readonly script: string;
  readonly bucket: string;
  readonly hyperdriveId: string;
  readonly from: string;
  readonly to: string;
}): Promise<WindowCloudflareMeters> {
  const run = async (query: string, variables: Record<string, unknown>) => {
    const res = await fetch(GRAPHQL_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${input.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        query,
        variables: { account: input.accountId, ...variables },
      }),
    });
    if (!res.ok)
      throw new Error(`Cloudflare GraphQL returned HTTP ${String(res.status)}`);
    return (await res.json()) as {
      data?: { viewer?: { accounts?: readonly Record<string, unknown>[] } };
    };
  };
  const nsRes = await run(
    `query($account:string!,$from:Time!,$to:Time!,$script:string!){
      viewer{accounts(filter:{accountTag:$account}){
        objects:durableObjectsInvocationsAdaptiveGroups(limit:100,filter:{datetime_geq:$from,datetime_lt:$to,scriptName:$script}){sum{requests} dimensions{namespaceId}}
      }}
    }`,
    { from: input.from, to: input.to, script: input.script }
  );
  const objects = (nsRes.data?.viewer?.accounts?.[0]?.['objects'] ??
    []) as readonly {
    sum: { requests: number };
    dimensions: { namespaceId: string };
  }[];
  const namespaces = objects.map((row) => row.dimensions.namespaceId);
  const mainRes = await run(
    `query($account:string!,$from:Time!,$to:Time!,$script:string!,$bucket:string!){
      viewer{accounts(filter:{accountTag:$account}){
        worker:workersInvocationsAdaptive(limit:100,filter:{datetime_geq:$from,datetime_lt:$to,scriptName:$script}){sum{requests cpuTimeUs}}
        r2:r2OperationsAdaptiveGroups(limit:100,filter:{datetime_geq:$from,datetime_lt:$to,bucketName:$bucket}){sum{requests} dimensions{actionType}}
      }}
    }`,
    {
      from: input.from,
      to: input.to,
      script: input.script,
      bucket: input.bucket,
    }
  );
  const acct = mainRes.data?.viewer?.accounts?.[0] ?? {};
  const workerRows = (acct['worker'] ?? []) as readonly {
    sum: { requests: number; cpuTimeUs: number };
  }[];
  const r2Rows = (acct['r2'] ?? []) as readonly {
    sum: { requests: number };
    dimensions: { actionType: string };
  }[];
  let objectGbSeconds = 0;
  let objectRowsRead = 0;
  let objectRowsWritten = 0;
  if (namespaces.length > 0) {
    const objRes = await run(
      `query($account:string!,$from:Time!,$to:Time!,$namespaces:[string!]){
        viewer{accounts(filter:{accountTag:$account}){
          duration:durableObjectsPeriodicGroups(limit:100,filter:{datetime_geq:$from,datetime_lt:$to,namespaceId_in:$namespaces}){sum{duration rowsRead rowsWritten}}
        }}
      }`,
      { from: input.from, to: input.to, namespaces }
    );
    const durRows = (objRes.data?.viewer?.accounts?.[0]?.['duration'] ??
      []) as readonly {
      sum: { duration: number; rowsRead: number; rowsWritten: number };
    }[];
    for (const row of durRows) {
      objectGbSeconds += row.sum.duration;
      objectRowsRead += row.sum.rowsRead;
      objectRowsWritten += row.sum.rowsWritten;
    }
  }
  return {
    workerRequests: workerRows.reduce((s, r) => s + r.sum.requests, 0),
    workerCpuMs: workerRows.reduce((s, r) => s + r.sum.cpuTimeUs, 0) / 1_000,
    objectRequests: objects.reduce((s, r) => s + r.sum.requests, 0),
    objectGbSeconds,
    objectRowsRead,
    objectRowsWritten,
    r2ClassAOps: r2Rows
      .filter((r) => r2OperationClass(r.dimensions.actionType) === 'a')
      .reduce((s, r) => s + r.sum.requests, 0),
    r2ClassBOps: r2Rows
      .filter((r) => r2OperationClass(r.dimensions.actionType) === 'b')
      .reduce((s, r) => s + r.sum.requests, 0),
  };
}

async function runVirtualPlayer(
  origin: string,
  deadlineMs: number,
  buckets: Map<string, MutableAction>,
  rng: () => number
): Promise<void> {
  while (Date.now() < deadlineMs) {
    const pick = rng();
    if (pick < 0.5) {
      const sample = await timedFetch(`${origin}/api/health`, {
        method: 'GET',
      });
      record(buckets, 'health', sample);
    } else if (pick < 0.85) {
      const sample = await timedFetch(`${origin}/api/health/ready`, {
        method: 'GET',
      });
      record(buckets, 'healthReady', sample);
    } else {
      const sample = await timedFetch(`${origin}/api/pubsub/health`, {
        method: 'GET',
      });
      record(buckets, 'pubsubHealth', sample);
    }
    const pauseMs = Math.max(
      250,
      Math.min(MAX_ACTION_DELAY_MS, Math.round(rng() * MAX_ACTION_DELAY_MS))
    );
    const remaining = deadlineMs - Date.now();
    if (remaining <= 0) break;
    await Bun.sleep(Math.min(pauseMs, remaining));
  }
}

export function formatReportMarkdown(report: LoadTestReport): string {
  const lines = [
    `### M3 Option (b) load-test report`,
    '',
    `- Origin: \`${report.apiOrigin}\``,
    `- Window: \`${report.startedAt}\` to \`${report.endedAt}\``,
    `- Players: ${String(report.players)}, duration: ${String(report.durationMinutes)} min`,
    `- Predicted incremental cost: $${report.quote.expectedTotalUsd.toFixed(4)} (worst-case cap $${report.quote.worstCaseTotalUsd.toFixed(4)})`,
    '',
    '| Action | Count | Errors | Sent (B) | Received (B) | p50 (ms) | p95 (ms) | p99 (ms) |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
    ...report.actions.map(
      (a) =>
        `| ${a.action} | ${String(a.count)} | ${String(a.errors)} | ${String(a.bytesSent)} | ${String(a.bytesReceived)} | ${String(percentile(a.latenciesMs, 50))} | ${String(percentile(a.latenciesMs, 95))} | ${String(percentile(a.latenciesMs, 99))} |`
    ),
    '',
  ];
  if (report.cloudflare !== null) {
    const cf = report.cloudflare;
    lines.push(
      '#### Measured Cloudflare meters (test Worker & bucket only)',
      '',
      `- Worker requests: ${String(cf.workerRequests)}`,
      `- Worker CPU (ms): ${String(cf.workerCpuMs)}`,
      `- DO requests: ${String(cf.objectRequests)}`,
      `- DO active GB-s: ${String(cf.objectGbSeconds)}`,
      `- DO rows read / written: ${String(cf.objectRowsRead)} / ${String(cf.objectRowsWritten)}`,
      `- R2 Class A / B: ${String(cf.r2ClassAOps)} / ${String(cf.r2ClassBOps)}`,
      ''
    );
  }
  if (report.database !== null) {
    const db = report.database;
    lines.push(
      '#### Measured PlanetScale test-branch meters',
      '',
      `- \`pg_stat_statements\` calls: ${String(db.statementsTotal)}`,
      `- \`pg_stat_statements\` rows: ${String(db.rowsReturnedTotal)}`,
      `- \`pg_database_size\` bytes: ${String(db.databaseBytes)}`,
      ''
    );
  }
  return lines.join('\n');
}

async function main(): Promise<void> {
  const originUrl = assertTestApiOrigin(process.env['M3_API_ORIGIN'] ?? '');
  const players = Number(process.env['M3_SIMULATED_PLAYERS'] ?? '50');
  const durationMinutes = Number(process.env['M3_DURATION_MINUTES'] ?? '60');
  const clusterSize =
    process.env['M3_CLUSTER_SIZE'] === 'PS_10' ||
    process.env['M3_CLUSTER_SIZE'] === 'PS_DEV_AWS_ARM'
      ? process.env['M3_CLUSTER_SIZE']
      : 'PS_20';
  const budgetCapUsd = Number(
    process.env['M3_BUDGET_CAP_USD'] ?? String(HARD_BUDGET_CAP_USD)
  );
  const quote = buildLoadTestQuote({
    players,
    durationMinutes,
    clusterSize,
    budgetCapUsd,
  });
  if (!quote.withinCap)
    throw new Error('quote exceeds approved budget cap; aborting load test');

  const readUrl = process.env['OBS_READONLY_DATABASE_URL']?.trim() ?? '';
  if (readUrl.length > 0) await assertEmptyDatabase(readUrl);

  const startedAt = new Date().toISOString();
  const deadlineMs = Date.now() + durationMinutes * 60_000;
  const buckets = new Map<string, MutableAction>();
  await Promise.all(
    Array.from({ length: players }, () =>
      runVirtualPlayer(originUrl.origin, deadlineMs, buckets, Math.random)
    )
  );
  const endedAt = new Date().toISOString();

  const cfToken = process.env['CLOUDFLARE_ANALYTICS_TOKEN']?.trim() ?? '';
  const accountId = process.env['CLOUDFLARE_ACCOUNT_ID']?.trim() ?? '';
  const script = process.env['M3_WORKER_NAME']?.trim() ?? '';
  const bucket = process.env['M3_BUCKET_NAME']?.trim() ?? '';
  const hyperdriveId = process.env['M3_HYPERDRIVE_ID']?.trim() ?? '';
  const cloudflare =
    cfToken && accountId && script && bucket && hyperdriveId
      ? await queryWindowCloudflareMeters({
          accountId,
          token: cfToken,
          script,
          bucket,
          hyperdriveId,
          from: startedAt,
          to: endedAt,
        }).catch((error: unknown) => {
          console.error(`[m3] analytics query failed: ${String(error)}`);
          return null;
        })
      : null;

  const database = readUrl
    ? await readDatabaseMeters(readUrl).catch((error: unknown) => {
        console.error(`[m3] db meter query failed: ${String(error)}`);
        return null;
      })
    : null;

  const report: LoadTestReport = {
    apiOrigin: originUrl.origin,
    startedAt,
    endedAt,
    players,
    durationMinutes,
    quote,
    actions: [...buckets.entries()].map(([action, data]) => ({
      action,
      ...data,
    })),
    cloudflare,
    database,
  };
  const outFile = process.env['M3_REPORT_PATH']?.trim();
  if (outFile) writeFileSync(outFile, `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(formatReportMarkdown(report));
}

if (import.meta.main) await main();
