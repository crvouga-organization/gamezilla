import { SQL } from 'bun';
import { r2OperationClass } from './cloudflare-usage';
import type {
  DatabaseMeters,
  WindowCloudflareMeters,
} from './m3-load-test-model';

const GRAPHQL_URL = 'https://api.cloudflare.com/client/v4/graphql';

export async function assertEmptyDatabase(readUrl: string): Promise<void> {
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
          `refusing non-empty branch: public.${row.table_name} has ${String(counts?.total)} rows`
        );
    }
  } finally {
    await sql.close();
  }
}

export async function readDatabaseMeters(
  readUrl: string
): Promise<DatabaseMeters> {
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

export async function queryWindowCloudflareMeters(input: {
  readonly accountId: string;
  readonly token: string;
  readonly script: string;
  readonly bucket: string;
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
    if (!res.ok) throw new Error(`GraphQL HTTP ${String(res.status)}`);
    return (await res.json()) as {
      data?: { viewer?: { accounts?: readonly Record<string, unknown>[] } };
    };
  };
  const nsRes = await run(
    `query($account:string!,$from:Time!,$to:Time!,$script:string!){viewer{accounts(filter:{accountTag:$account}){objects:durableObjectsInvocationsAdaptiveGroups(limit:100,filter:{datetime_geq:$from,datetime_lt:$to,scriptName:$script}){sum{requests} dimensions{namespaceId}}}}}`,
    { from: input.from, to: input.to, script: input.script }
  );
  const objects = (nsRes.data?.viewer?.accounts?.[0]?.['objects'] ??
    []) as readonly {
    sum: { requests: number };
    dimensions: { namespaceId: string };
  }[];
  const namespaces = objects.map((row) => row.dimensions.namespaceId);
  const mainRes = await run(
    `query($account:string!,$from:Time!,$to:Time!,$script:string!,$bucket:string!){viewer{accounts(filter:{accountTag:$account}){worker:workersInvocationsAdaptive(limit:100,filter:{datetime_geq:$from,datetime_lt:$to,scriptName:$script}){sum{requests cpuTimeUs}} r2:r2OperationsAdaptiveGroups(limit:100,filter:{datetime_geq:$from,datetime_lt:$to,bucketName:$bucket}){sum{requests} dimensions{actionType}}}}}`,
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
      `query($account:string!,$from:Time!,$to:Time!,$namespaces:[string!]){viewer{accounts(filter:{accountTag:$account}){duration:durableObjectsPeriodicGroups(limit:100,filter:{datetime_geq:$from,datetime_lt:$to,namespaceId_in:$namespaces}){sum{duration rowsRead rowsWritten}}}}}`,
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

export function subtractDbMeters(
  after: DatabaseMeters | null,
  before: DatabaseMeters | null
): DatabaseMeters | null {
  if (!after || !before) return after;
  return {
    statementsTotal: Math.max(
      0,
      after.statementsTotal - before.statementsTotal
    ),
    rowsReturnedTotal: Math.max(
      0,
      after.rowsReturnedTotal - before.rowsReturnedTotal
    ),
    databaseBytes: Math.max(0, after.databaseBytes - before.databaseBytes),
  };
}

export async function readCfIfConfigured(
  from: string,
  to: string
): Promise<WindowCloudflareMeters | null> {
  const token = process.env['CLOUDFLARE_ANALYTICS_TOKEN']?.trim() ?? '';
  const accountId = process.env['CLOUDFLARE_ACCOUNT_ID']?.trim() ?? '';
  const script = process.env['M3_WORKER_NAME']?.trim() ?? '';
  const bucket = process.env['M3_BUCKET_NAME']?.trim() ?? '';
  if (!token || !accountId || !script || !bucket) return null;
  return queryWindowCloudflareMeters({
    accountId,
    token,
    script,
    bucket,
    from,
    to,
  }).catch(() => null);
}

export const QUERY_MAP = {
  puzzleVisit: [
    { name: 'chessPuzzleProfile' },
    { name: 'chessPuzzleFeedSettings' },
    { name: 'chessPuzzlePool', params: { ratingMin: 800, ratingMax: 2000 } },
    { name: 'puzzleContentPlatformPacks' },
    { name: 'puzzleContentAttemptsOwned' },
  ],
  appOpenCold: [
    { name: 'ownProfile' },
    { name: 'ownPrivacySettings' },
    { name: 'ownAccountPrivacy' },
    { name: 'friendships' },
    { name: 'friendRequests' },
    { name: 'userBlocks' },
    { name: 'mySpaces' },
    { name: 'openSpaceSessions' },
    { name: 'matchRecord' },
    { name: 'matchActivity' },
  ],
  appOpenAfterPlay: [
    { name: 'ownProfile' },
    { name: 'matchRecord' },
    { name: 'matchActivity' },
    { name: 'openSpaceSessions' },
  ],
  appOpenUnchanged: [{ name: 'ownProfile' }, { name: 'openSpaceSessions' }],
} as const;
