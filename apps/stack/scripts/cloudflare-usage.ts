import { PLACED_ROUND_STATUS } from '@apps/api/placed-schedule';
import { present } from '@platform/assert-shared/present';
import type { HttpFetch } from '@platform/http-client-shared/types';
import {
  type CpuPerInvocation,
  type HourlyUsage,
  MEASURED_COST_DAYS,
  type MeasuredUsage,
} from '@product/infra-cost-shared/infra-cost-usage';
import * as z from 'zod';

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const GRAPHQL_URL = 'https://api.cloudflare.com/client/v4/graphql';

export type UsageWindow = { readonly from: string; readonly to: string };

export function lastCompleteDays(nowMs: number): UsageWindow {
  const day = (daysAgo: number) =>
    new Date(nowMs - daysAgo * DAY_MS).toISOString().slice(0, 10);
  return { from: day(MEASURED_COST_DAYS), to: day(1) };
}

export function lastCompleteHour(nowMs: number): UsageWindow {
  const isoSecond = (ms: number) =>
    new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const endMs = Math.floor(nowMs / HOUR_MS) * HOUR_MS;
  return { from: isoSecond(endMs - HOUR_MS), to: isoSecond(endMs) };
}

type R2Class = 'a' | 'b' | 'free';

export function r2OperationClass(action: string): R2Class {
  if (/^(?:Delete|Abort)/.test(action)) return 'free';
  if (/^(?:Head|Get|UsageSummary)/.test(action)) return 'b';
  return 'a';
}

const count = z.number().nonnegative();
const requests = z.object({ requests: count });

const namespacesSchema = z.object({
  objects: z.array(
    z.object({
      sum: requests,
      dimensions: z.object({ namespaceId: z.string().min(1) }),
    })
  ),
});

const cpuSchema = z
  .array(
    z.object({
      sum: z.object({ requests: count, cpuTimeUs: count }),
      quantiles: z.object({ cpuTimeP90: count, cpuTimeP99: count }),
    })
  )
  .max(1);

export type NamespaceObjectUsage = {
  readonly namespaceId: string;
  readonly requests: number;
  readonly gbSeconds: number;
  readonly activeTimeUs: number;
  readonly rowsRead: number;
  readonly rowsWritten: number;
  readonly storedBytes: number;
};

export type CloudflareUsageReport = {
  readonly usage: MeasuredUsage;
  readonly namespaces: readonly NamespaceObjectUsage[];
  readonly busiestNamespaceId: string | null;
};

const durationRowSchema = z.object({
  sum: z.object({
    duration: count,
    activeTime: count.optional(),
    rowsRead: count,
    rowsWritten: count,
  }),
  dimensions: z.object({ namespaceId: z.string().min(1) }).optional(),
});

const storageRowSchema = z.object({
  max: z.object({ storedBytes: count }),
  dimensions: z.object({ namespaceId: z.string().min(1) }).optional(),
});

const usageSchema = z.object({
  playerCpu: cpuSchema,
  roundCpu: cpuSchema,
  cronCpu: cpuSchema,
  worker: z.array(
    z.object({
      sum: z.object({ requests: count, cpuTimeUs: count }),
      dimensions: z.object({ date: z.string() }),
    })
  ),
  duration: z.array(durationRowSchema),
  busiest: z.array(
    z.object({
      sum: z.object({ activeTime: count }),
      dimensions: z
        .object({
          objectId: z.string().optional(),
          namespaceId: z.string().min(1).optional(),
        })
        .optional(),
    })
  ),
  database: z
    .array(z.object({ sum: z.object({ queryLatency: count }) }))
    .length(1),
  objectStorage: z.array(storageRowSchema),
  r2: z.array(
    z.object({
      sum: requests,
      dimensions: z.object({ actionType: z.string() }),
    })
  ),
  r2Storage: z.array(
    z.object({ max: z.object({ payloadSize: count, metadataSize: count }) })
  ),
});

const NAMESPACES_QUERY = `query($account:string!,$from:Date!,$to:Date!,$script:string!){
  viewer{accounts(filter:{accountTag:$account}){
    objects:durableObjectsInvocationsAdaptiveGroups(limit:100,filter:{date_geq:$from,date_leq:$to,scriptName:$script}){sum{requests} dimensions{namespaceId}}
  }}
}`;

function cpuQuery(alias: string, filter: string): string {
  return `${alias}:workersInvocationsAdaptive(limit:2,filter:{date:$to,scriptName:$script,${filter}}){sum{requests cpuTimeUs} quantiles{cpuTimeP90 cpuTimeP99} dimensions{date}}`;
}

const ROUND_STATUS = String(PLACED_ROUND_STATUS);
const USAGE_QUERY = `query($account:string!,$from:Date!,$to:Date!,$script:string!,$bucket:string!,$database:string!,$namespaces:[string!]){
  viewer{accounts(filter:{accountTag:$account}){
    worker:workersInvocationsAdaptive(limit:100,filter:{date_geq:$from,date_leq:$to,scriptName:$script}){sum{requests cpuTimeUs} dimensions{date}}
    ${cpuQuery('playerCpu', `eventType:"fetch",httpResponseStatus_neq:${ROUND_STATUS}`)}
    ${cpuQuery('roundCpu', `eventType:"fetch",httpResponseStatus:${ROUND_STATUS}`)}
    ${cpuQuery('cronCpu', 'eventType:"cron"')}
    duration:durableObjectsPeriodicGroups(limit:100,filter:{date_geq:$from,date_leq:$to,namespaceId_in:$namespaces}){sum{duration activeTime rowsRead rowsWritten} dimensions{namespaceId}}
    busiest:durableObjectsPeriodicGroups(limit:1,filter:{date:$to,namespaceId_in:$namespaces},orderBy:[sum_activeTime_DESC]){sum{activeTime} dimensions{objectId namespaceId}}
    database:hyperdriveQueriesAdaptiveGroups(limit:1,filter:{date_geq:$from,date_leq:$to,configId:$database},orderBy:[sum_queryLatency_DESC]){sum{queryLatency} dimensions{datetimeMinute}}
    objectStorage:durableObjectsSqlStorageGroups(limit:100,filter:{date:$to,namespaceId_in:$namespaces}){max{storedBytes} dimensions{namespaceId}}
    r2:r2OperationsAdaptiveGroups(limit:100,filter:{date_geq:$from,date_leq:$to,bucketName:$bucket}){sum{requests} dimensions{actionType}}
    r2Storage:r2StorageAdaptiveGroups(limit:1,filter:{date:$to,bucketName:$bucket}){max{payloadSize metadataSize}}
  }}
}`;

const hourlyUsageSchema = z.object({
  worker: z.array(
    z.object({
      sum: z.object({ requests: count, cpuTimeUs: count }),
    })
  ),
  database: z
    .array(z.object({ sum: z.object({ queryLatency: count }) }))
    .max(1),
  r2: z.array(
    z.object({
      sum: requests,
      dimensions: z.object({ actionType: z.string() }),
    })
  ),
});

const hourlyObjectsSchema = z.object({
  duration: z.array(
    z.object({
      sum: z.object({ duration: count, rowsRead: count, rowsWritten: count }),
    })
  ),
  busiest: z.array(z.object({ sum: z.object({ activeTime: count }) })),
});

const HOURLY_NAMESPACES_QUERY = `query($account:string!,$from:Time!,$to:Time!,$script:string!){
  viewer{accounts(filter:{accountTag:$account}){
    objects:durableObjectsInvocationsAdaptiveGroups(limit:100,filter:{datetime_geq:$from,datetime_lt:$to,scriptName:$script}){sum{requests} dimensions{namespaceId}}
  }}
}`;

const HOURLY_USAGE_QUERY = `query($account:string!,$from:Time!,$to:Time!,$script:string!,$bucket:string!,$database:string!){
  viewer{accounts(filter:{accountTag:$account}){
    worker:workersInvocationsAdaptive(limit:100,filter:{datetime_geq:$from,datetime_lt:$to,scriptName:$script}){sum{requests cpuTimeUs}}
    database:hyperdriveQueriesAdaptiveGroups(limit:1,filter:{datetime_geq:$from,datetime_lt:$to,configId:$database},orderBy:[sum_queryLatency_DESC]){sum{queryLatency} dimensions{datetimeMinute}}
    r2:r2OperationsAdaptiveGroups(limit:100,filter:{datetime_geq:$from,datetime_lt:$to,bucketName:$bucket}){sum{requests} dimensions{actionType}}
  }}
}`;

const HOURLY_OBJECTS_QUERY = `query($account:string!,$from:Time!,$to:Time!,$namespaces:[string!]){
  viewer{accounts(filter:{accountTag:$account}){
    duration:durableObjectsPeriodicGroups(limit:1,filter:{datetime_geq:$from,datetime_lt:$to,namespaceId_in:$namespaces}){sum{duration rowsRead rowsWritten}}
    busiest:durableObjectsPeriodicGroups(limit:1,filter:{datetime_geq:$from,datetime_lt:$to,namespaceId_in:$namespaces},orderBy:[sum_activeTime_DESC]){sum{activeTime} dimensions{objectId}}
  }}
}`;

function sumOf<T>(rows: readonly T[], read: (row: T) => number): number {
  return rows.reduce((total, row) => total + read(row), 0);
}

function r2Operations(
  rows: readonly {
    readonly sum: { readonly requests: number };
    readonly dimensions: { readonly actionType: string };
  }[],
  wanted: R2Class
): number {
  return sumOf(
    rows.filter(
      (row) => r2OperationClass(row.dimensions.actionType) === wanted
    ),
    (row) => row.sum.requests
  );
}

function cpuPerInvocation(rows: z.infer<typeof cpuSchema>): CpuPerInvocation {
  const [row] = rows;
  if (row === undefined || row.sum.requests === 0)
    return { invocations: 0, meanMs: 0, p90Ms: 0, p99Ms: 0 };
  return {
    invocations: row.sum.requests,
    meanMs: row.sum.cpuTimeUs / row.sum.requests / 1_000,
    p90Ms: row.quantiles.cpuTimeP90 / 1_000,
    p99Ms: row.quantiles.cpuTimeP99 / 1_000,
  };
}

type UsageRequest = {
  readonly fetch: HttpFetch;
  readonly accountId: string;
  readonly token: string;
  readonly script: string;
  readonly bucket: string;
  readonly database: string;
  readonly window: UsageWindow;
};

const envelopeSchema = z.object({
  data: z
    .object({
      viewer: z.object({ accounts: z.array(z.unknown()).length(1) }),
    })
    .nullish(),
  errors: z.array(z.object({ message: z.string() })).nullish(),
});

async function queryAccount(
  request: Pick<UsageRequest, 'fetch' | 'accountId' | 'token'>,
  query: string,
  variables: Readonly<Record<string, unknown>>
): Promise<unknown> {
  const response = await request.fetch(GRAPHQL_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${request.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      query,
      variables: {
        account: request.accountId,
        ...variables,
      },
    }),
  });
  if (!response.ok)
    throw new Error(
      `Cloudflare usage unavailable: HTTP ${String(response.status)}`
    );
  const envelope = envelopeSchema.parse(await response.json());
  if (envelope.errors?.length)
    throw new Error(
      `Cloudflare usage refused: ${envelope.errors.map((error) => error.message).join('; ')}`
    );
  return present(envelope.data, 'Cloudflare usage data').viewer.accounts[0];
}

function buildNamespaceBreakdown(
  objects: z.infer<typeof namespacesSchema>['objects'],
  duration: readonly z.infer<typeof durationRowSchema>[],
  storage: readonly z.infer<typeof storageRowSchema>[]
): readonly NamespaceObjectUsage[] {
  const byId = new Map<
    string,
    {
      requests: number;
      gbSeconds: number;
      activeTimeUs: number;
      rowsRead: number;
      rowsWritten: number;
      storedBytes: number;
    }
  >();
  const ensure = (namespaceId: string) => {
    const existing = byId.get(namespaceId);
    if (existing !== undefined) return existing;
    const fresh = {
      requests: 0,
      gbSeconds: 0,
      activeTimeUs: 0,
      rowsRead: 0,
      rowsWritten: 0,
      storedBytes: 0,
    };
    byId.set(namespaceId, fresh);
    return fresh;
  };
  for (const row of objects)
    ensure(row.dimensions.namespaceId).requests += row.sum.requests;
  for (const row of duration) {
    const id = row.dimensions?.namespaceId;
    if (id === undefined) continue;
    const entry = ensure(id);
    entry.gbSeconds += row.sum.duration;
    entry.activeTimeUs += row.sum.activeTime ?? 0;
    entry.rowsRead += row.sum.rowsRead;
    entry.rowsWritten += row.sum.rowsWritten;
  }
  for (const row of storage) {
    const id = row.dimensions?.namespaceId;
    if (id === undefined) continue;
    const entry = ensure(id);
    entry.storedBytes = Math.max(entry.storedBytes, row.max.storedBytes);
  }
  return [...byId.entries()]
    .map(([namespaceId, stats]) => ({ namespaceId, ...stats }))
    .sort((a, b) => b.requests - a.requests || b.gbSeconds - a.gbSeconds);
}

function roundUsage(value: number): number {
  return Math.round(value * 1_000) / 1_000;
}

export function namespaceUsageReport(
  namespaces: readonly NamespaceObjectUsage[]
): string {
  if (namespaces.length === 0) return '';
  return [
    '### Durable Object usage by namespace',
    '',
    '| Namespace | Requests | Duration (GB-s) | Active (s) | Rows read | Rows written | Stored (B) |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...namespaces.map(
      (ns) =>
        `| ${ns.namespaceId} | ${ns.requests} | ${roundUsage(ns.gbSeconds)} | ${roundUsage(ns.activeTimeUs / 1_000_000)} | ${ns.rowsRead} | ${ns.rowsWritten} | ${ns.storedBytes} |`
    ),
    '',
  ].join('\n');
}

function toMeasuredUsage(
  objects: z.infer<typeof namespacesSchema>['objects'],
  usage: z.infer<typeof usageSchema>
): MeasuredUsage {
  return {
    days: new Set(usage.worker.map((row) => row.dimensions.date)).size,
    workerRequests: sumOf(usage.worker, (row) => row.sum.requests),
    workerCpuMs: sumOf(usage.worker, (row) => row.sum.cpuTimeUs) / 1_000,
    objectRequests: sumOf(objects, (row) => row.sum.requests),
    objectGbSeconds: sumOf(usage.duration, (row) => row.sum.duration),
    objectRowsRead: sumOf(usage.duration, (row) => row.sum.rowsRead),
    objectRowsWritten: sumOf(usage.duration, (row) => row.sum.rowsWritten),
    objectStoredBytes: sumOf(usage.objectStorage, (row) => row.max.storedBytes),
    busiestObjectAwakeShare:
      sumOf(usage.busiest, (row) => row.sum.activeTime) / (DAY_MS * 1_000),
    databaseBusiestMinuteMs: sumOf(
      usage.database,
      (row) => row.sum.queryLatency
    ),
    r2ClassAOps: r2Operations(usage.r2, 'a'),
    r2ClassBOps: r2Operations(usage.r2, 'b'),
    r2StoredBytes: sumOf(
      usage.r2Storage,
      (row) => row.max.payloadSize + row.max.metadataSize
    ),
    cpu: {
      player: cpuPerInvocation(usage.playerCpu),
      round: cpuPerInvocation(usage.roundCpu),
      cron: cpuPerInvocation(usage.cronCpu),
    },
  };
}

export async function readCloudflareUsageReport(
  request: UsageRequest
): Promise<CloudflareUsageReport> {
  const { objects } = namespacesSchema.parse(
    await queryAccount(request, NAMESPACES_QUERY, {
      ...request.window,
      script: request.script,
    })
  );
  const usage = usageSchema.parse(
    await queryAccount(request, USAGE_QUERY, {
      ...request.window,
      script: request.script,
      bucket: request.bucket,
      database: request.database,
      namespaces: objects.map((row) => row.dimensions.namespaceId),
    })
  );
  return {
    namespaces: buildNamespaceBreakdown(
      objects,
      usage.duration,
      usage.objectStorage
    ),
    busiestNamespaceId: usage.busiest[0]?.dimensions?.namespaceId ?? null,
    usage: toMeasuredUsage(objects, usage),
  };
}

export async function readCloudflareUsage(
  request: UsageRequest
): Promise<MeasuredUsage> {
  return (await readCloudflareUsageReport(request)).usage;
}

export async function readCloudflareHourlyUsage(
  request: UsageRequest
): Promise<HourlyUsage> {
  const { objects } = namespacesSchema.parse(
    await queryAccount(request, HOURLY_NAMESPACES_QUERY, {
      ...request.window,
      script: request.script,
    })
  );
  const usage = hourlyUsageSchema.parse(
    await queryAccount(request, HOURLY_USAGE_QUERY, {
      ...request.window,
      script: request.script,
      bucket: request.bucket,
      database: request.database,
    })
  );
  const namespaces = objects.map((row) => row.dimensions.namespaceId);
  const objectUsage =
    namespaces.length === 0
      ? { duration: [], busiest: [] }
      : hourlyObjectsSchema.parse(
          await queryAccount(request, HOURLY_OBJECTS_QUERY, {
            ...request.window,
            namespaces,
          })
        );
  return {
    workerRequests: sumOf(usage.worker, (row) => row.sum.requests),
    workerCpuMs: sumOf(usage.worker, (row) => row.sum.cpuTimeUs) / 1_000,
    objectRequests: sumOf(objects, (row) => row.sum.requests),
    objectGbSeconds: sumOf(objectUsage.duration, (row) => row.sum.duration),
    objectRowsRead: sumOf(objectUsage.duration, (row) => row.sum.rowsRead),
    objectRowsWritten: sumOf(
      objectUsage.duration,
      (row) => row.sum.rowsWritten
    ),
    busiestObjectAwakeShare:
      sumOf(objectUsage.busiest, (row) => row.sum.activeTime) /
      (HOUR_MS * 1_000),
    databaseBusiestMinuteMs: sumOf(
      usage.database,
      (row) => row.sum.queryLatency
    ),
    r2ClassAOps: r2Operations(usage.r2, 'a'),
    r2ClassBOps: r2Operations(usage.r2, 'b'),
  };
}
