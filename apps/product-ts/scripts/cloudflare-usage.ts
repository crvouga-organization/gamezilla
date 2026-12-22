import { PLACED_ROUND_STATUS } from '@apps/product-api-ts/placed-schedule';
import {
  type CpuPerInvocation,
  MEASURED_COST_DAYS,
  type MeasuredUsage,
} from '@libs/infra-cost-shared-ts/infra-cost-usage';
import { present } from '@pkgs/assert-root-shared-ts/present';
import type { HttpFetch } from '@pkgs/http-client-shared-ts/types';
import * as z from 'zod';

const DAY_MS = 86_400_000;
const GRAPHQL_URL = 'https://api.cloudflare.com/client/v4/graphql';

export type UsageWindow = { readonly from: string; readonly to: string };

export function lastCompleteDays(nowMs: number): UsageWindow {
  const day = (daysAgo: number) =>
    new Date(nowMs - daysAgo * DAY_MS).toISOString().slice(0, 10);
  return { from: day(MEASURED_COST_DAYS), to: day(1) };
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
  duration: z.array(
    z.object({
      sum: z.object({ duration: count, rowsRead: count, rowsWritten: count }),
    })
  ),
  busiest: z.array(z.object({ sum: z.object({ activeTime: count }) })),
  database: z
    .array(z.object({ sum: z.object({ queryLatency: count }) }))
    .length(1),
  objectStorage: z.array(z.object({ max: z.object({ storedBytes: count }) })),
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
    duration:durableObjectsPeriodicGroups(limit:1,filter:{date_geq:$from,date_leq:$to,namespaceId_in:$namespaces}){sum{duration rowsRead rowsWritten}}
    busiest:durableObjectsPeriodicGroups(limit:1,filter:{date:$to,namespaceId_in:$namespaces},orderBy:[sum_activeTime_DESC]){sum{activeTime} dimensions{objectId}}
    database:hyperdriveQueriesAdaptiveGroups(limit:1,filter:{date_geq:$from,date_leq:$to,configId:$database},orderBy:[sum_queryLatency_DESC]){sum{queryLatency} dimensions{datetimeMinute}}
    objectStorage:durableObjectsSqlStorageGroups(limit:100,filter:{date:$to,namespaceId_in:$namespaces}){max{storedBytes} dimensions{namespaceId}}
    r2:r2OperationsAdaptiveGroups(limit:100,filter:{date_geq:$from,date_leq:$to,bucketName:$bucket}){sum{requests} dimensions{actionType}}
    r2Storage:r2StorageAdaptiveGroups(limit:1,filter:{date:$to,bucketName:$bucket}){max{payloadSize metadataSize}}
  }}
}`;

function sumOf<T>(rows: readonly T[], read: (row: T) => number): number {
  return rows.reduce((total, row) => total + read(row), 0);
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
  request: UsageRequest,
  query: string,
  extra: Readonly<Record<string, unknown>>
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
        ...request.window,
        script: request.script,
        ...extra,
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

export async function readCloudflareUsage(
  request: UsageRequest
): Promise<MeasuredUsage> {
  const { objects } = namespacesSchema.parse(
    await queryAccount(request, NAMESPACES_QUERY, {})
  );
  const usage = usageSchema.parse(
    await queryAccount(request, USAGE_QUERY, {
      bucket: request.bucket,
      database: request.database,
      namespaces: objects.map((row) => row.dimensions.namespaceId),
    })
  );
  const r2 = (wanted: R2Class) =>
    sumOf(
      usage.r2.filter(
        (row) => r2OperationClass(row.dimensions.actionType) === wanted
      ),
      (row) => row.sum.requests
    );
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
    r2ClassAOps: r2('a'),
    r2ClassBOps: r2('b'),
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
