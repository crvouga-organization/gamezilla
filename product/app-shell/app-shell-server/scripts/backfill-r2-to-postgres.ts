// @io-wall-ok process environment

import { wallClock } from '@platform/clock-shared/wall';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import { createScriptSecretStore } from '@platform/secret-store-shared/create-script-secret-store';
import { openPgClient } from '@platform/sql-client-postgres-server/connect';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import {
  appObjectStoreRootPrefix,
  appPostgresDbScope,
} from '@product/infra-storage-shared/scope';
import {
  copyBugReportsToPostgres,
  copyRoomsToPostgres,
  deleteVerifiedKeys,
  isBinaryAssetKey,
  type PrefixVerifyResult,
  verifyBugReports,
  verifyRooms,
} from './backfill-r2-to-postgres-ops';

export { isBinaryAssetKey };
export type BackfillMode = 'copy' | 'verify' | 'delete-verified';
export type BackfillPrefix = 'rooms' | 'bug-reports' | 'all';

export type BackfillSummary = {
  readonly mode: BackfillMode;
  readonly prefix: BackfillPrefix;
  readonly ok: boolean;
  readonly copiedRooms?: number;
  readonly copiedBugReports?: number;
  readonly copiedDailyLimits?: number;
  readonly deletedKeys?: number;
  readonly rooms?: PrefixVerifyResult;
  readonly bugReports?: PrefixVerifyResult;
};

type RunArgs = {
  readonly mode: BackfillMode;
  readonly prefix: BackfillPrefix;
  readonly db: SqlClient;
  readonly store: ObjectStore;
  readonly nowIso: string;
  readonly createId: () => string;
};

async function runCopy(
  args: RunArgs,
  doRooms: boolean,
  doBugReports: boolean
): Promise<BackfillSummary> {
  const copiedRooms = doRooms ? await copyRoomsToPostgres(args) : undefined;
  const copiedBugs = doBugReports
    ? await copyBugReportsToPostgres(args)
    : undefined;
  return {
    mode: 'copy',
    prefix: args.prefix,
    ok: true,
    ...(copiedRooms === undefined ? {} : { copiedRooms }),
    ...(copiedBugs === undefined
      ? {}
      : {
          copiedBugReports: copiedBugs.reports,
          copiedDailyLimits: copiedBugs.dailyLimits,
        }),
  };
}

async function runVerify(
  args: RunArgs,
  doRooms: boolean,
  doBugReports: boolean
): Promise<BackfillSummary> {
  const rooms = doRooms ? await verifyRooms(args) : undefined;
  const bugReports = doBugReports ? await verifyBugReports(args) : undefined;
  const ok = (rooms?.ok ?? true) && (bugReports?.ok ?? true);
  return {
    mode: args.mode,
    prefix: args.prefix,
    ok,
    ...(rooms === undefined ? {} : { rooms }),
    ...(bugReports === undefined ? {} : { bugReports }),
  };
}

export async function runBackfill(args: RunArgs): Promise<BackfillSummary> {
  const doRooms = args.prefix === 'rooms' || args.prefix === 'all';
  const doBugReports = args.prefix === 'bug-reports' || args.prefix === 'all';
  if (args.mode === 'copy') return runCopy(args, doRooms, doBugReports);
  const summary = await runVerify(args, doRooms, doBugReports);
  if (args.mode === 'verify') return summary;
  if (!summary.ok) {
    throw new Error(
      `refusing delete-verified because verification failed: ${JSON.stringify(summary)}`
    );
  }
  const keysToDelete = [
    ...(summary.rooms?.verifiedKeys ?? []),
    ...(summary.bugReports?.verifiedKeys ?? []),
  ];
  const deletedKeys = await deleteVerifiedKeys(args.store, keysToDelete);
  return { ...summary, deletedKeys };
}

function parseFlag(args: readonly string[], name: string): string | null {
  const prefix = `--${name}=`;
  const found = args.find((arg) => arg.startsWith(prefix));
  return found === undefined ? null : found.slice(prefix.length);
}

function parseMode(raw: string | null): BackfillMode {
  if (raw === 'copy' || raw === 'verify' || raw === 'delete-verified') {
    return raw;
  }
  throw new Error(
    'Usage: backfill-r2-to-postgres.ts --mode=copy|verify|delete-verified [--prefix=rooms|bug-reports|all]'
  );
}

function parsePrefix(raw: string | null): BackfillPrefix {
  if (raw === null || raw === 'all') return 'all';
  if (raw === 'rooms' || raw === 'bug-reports') return raw;
  throw new Error('Invalid --prefix (expected rooms, bug-reports, or all)');
}

async function openCliObjectStore(): Promise<ObjectStore> {
  const secrets = createScriptSecretStore();
  const [endpoint, region, bucket, accessKeyId, secretAccessKey] =
    await Promise.all([
      secrets.getRequired('S3_ENDPOINT'),
      secrets.getRequired('S3_REGION'),
      secrets.getRequired('S3_BUCKET'),
      secrets.getRequired('S3_ACCESS_KEY_ID'),
      secrets.getRequired('S3_SECRET_ACCESS_KEY'),
    ]);
  const [{ createS3ObjectStore }, { createGlobalHttpClient }] =
    await Promise.all([
      import('@platform/object-store-s3-server/impl-s3'),
      import('@platform/http-client-shared/global'),
    ]);
  return createS3ObjectStore({
    endpoint: endpoint.readSecretValue(),
    region: region.readSecretValue(),
    bucket: bucket.readSecretValue(),
    accessKeyId: accessKeyId.readSecretValue(),
    secretAccessKey: secretAccessKey.readSecretValue(),
    rootPrefix: appObjectStoreRootPrefix(),
    http: createGlobalHttpClient(),
  });
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const mode = parseMode(parseFlag(args, 'mode'));
  const prefix = parsePrefix(parseFlag(args, 'prefix'));
  const databaseUrl =
    process.env['DATABASE_URL']?.trim() ||
    (
      await createScriptSecretStore().getRequired('DATABASE_URL')
    ).readSecretValue();
  const store = await openCliObjectStore();
  const { sqlClient } = await openPgClient({
    connectionString: databaseUrl,
    dbScope: appPostgresDbScope(),
    ensureSchema: false,
  });
  try {
    const summary = await runBackfill({
      mode,
      prefix,
      db: sqlClient,
      store,
      nowIso: new Date(wallClock.now()).toISOString(),
      createId: () => crypto.randomUUID(),
    });
    process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
    if (!summary.ok) process.exitCode = 1;
  } finally {
    await sqlClient.disconnect();
  }
}

if (import.meta.main) {
  await main();
}
