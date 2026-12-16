import type { Clock } from '@pkgs/clock-shared-ts/types';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { propagateRequestMeta } from '@pkgs/sql-client-root-shared-ts/statement-cache';
import sql from '@pkgs/sql-root-shared-ts/sql';
import type { MutationEnv } from '@pkgs/sync-engine-shared-ts/mutations-types';
import { fanoutRowsWithinCap } from '@pkgs/sync-engine-shared-ts/select-fanout-rows';
import type { QueryRow } from '@pkgs/sync-engine-shared-ts/v2';
import { wrapMutationDb } from '@pkgs/sync-engine-shared-ts/wrap-mutation-db';
import type { WriteCaptureSnapshot } from '@pkgs/sync-engine-shared-ts/write-capture';
import type { CreateId } from '@pkgs/uuid-shared-ts/create-id';

const AUTH_FANOUT_TABLES = new Set([
  'auth_account_devices',
  'auth_devices',
  'auth_external_accounts',
  'auth_users',
]);

type AuthCaptureTime = {
  readonly clock: Clock;
  readonly createId: CreateId;
};

type UserAuthRows = Record<string, Map<string, QueryRow>>;

function authCaptureEnv(deviceId: string, time: AuthCaptureTime): MutationEnv {
  return {
    actorId: deviceId,
    deviceId,
    accountId: null,
    isAnon: true,
    now: () => new Date(time.clock.now()),
    createId: time.createId,
  };
}

function wrapInnerTx(
  tx: SqlClient,
  env: MutationEnv
): {
  readonly client: SqlClient;
  readonly capture: () => WriteCaptureSnapshot;
} {
  const wrapped = wrapMutationDb(tx, env);
  const client: SqlClient = propagateRequestMeta(tx, {
    connect: () => tx.connect(),
    disconnect: () => tx.disconnect(),
    prepare: (query) => tx.prepare(query),
    query: (query) => wrapped.tx.query(query),
    run: (query) => wrapped.tx.run(query),
    transaction: (run, mode) => tx.transaction(run, mode),
  });
  return { client, capture: wrapped.getCapture };
}

export function createAuthWriteCapture(
  db: SqlClient,
  deviceId: string,
  time: AuthCaptureTime
): {
  readonly db: SqlClient;
  readonly captures: () => readonly WriteCaptureSnapshot[];
} {
  const env = authCaptureEnv(deviceId, time);
  const committed: WriteCaptureSnapshot[] = [];
  const top = wrapMutationDb(db, env);
  const client: SqlClient = propagateRequestMeta(db, {
    connect: () => db.connect(),
    disconnect: () => db.disconnect(),
    prepare: (query) => db.prepare(query),
    query: (query) => top.tx.query(query),
    run: (query) => top.tx.run(query),
    transaction: async (run, mode) => {
      let innerCapture: (() => WriteCaptureSnapshot) | undefined;
      const result = await db.transaction(async (inner) => {
        const sub = wrapInnerTx(inner, env);
        innerCapture = sub.capture;
        return run(sub.client);
      }, mode);
      const snapshot = innerCapture?.();
      if (snapshot !== undefined && snapshot.tables.length > 0) {
        committed.push(snapshot);
      }
      return result;
    },
  });
  return {
    db: client,
    captures: () => {
      const direct = top.getCapture();
      return direct.tables.length > 0 ? [direct, ...committed] : [...committed];
    },
  };
}

function ownerIdOf(table: string, row: QueryRow): string | null {
  const value = table === 'auth_users' ? row['id'] : row['user_id'];
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function appendUserRow(
  byUser: Map<string, UserAuthRows>,
  ownerId: string,
  table: string,
  row: QueryRow
): void {
  const id = row['id'];
  if (typeof id !== 'string' || id.length === 0) return;
  let tables = byUser.get(ownerId);
  if (tables === undefined) {
    tables = {};
    byUser.set(ownerId, tables);
  }
  let rows = tables[table];
  if (rows === undefined) {
    rows = new Map();
    tables[table] = rows;
  }
  rows.set(id, { ...row });
}

function addTableImages(
  byUser: Map<string, UserAuthRows>,
  table: string,
  images: readonly QueryRow[]
): void {
  for (const row of images) {
    const ownerId = ownerIdOf(table, row);
    if (ownerId !== null) appendUserRow(byUser, ownerId, table, row);
  }
}

function addCaptureImages(
  byUser: Map<string, UserAuthRows>,
  capture: WriteCaptureSnapshot
): boolean {
  for (const table of capture.tables) {
    if (!AUTH_FANOUT_TABLES.has(table)) continue;
    const images = capture.images[table];
    if (images === undefined) return false;
    addTableImages(byUser, table, images);
  }
  return true;
}

function collectCapturedAuthRows(
  captures: readonly WriteCaptureSnapshot[]
): Map<string, UserAuthRows> | null {
  const byUser = new Map<string, UserAuthRows>();
  for (const capture of captures) {
    if (!addCaptureImages(byUser, capture)) return null;
  }
  return byUser;
}

async function hasDeletionReceiptsFor(
  db: SqlClient,
  userId: string
): Promise<boolean> {
  try {
    const rows = await db.query(sql<{ readonly id: string }>`
      SELECT id FROM profile_deletion_receipts
      WHERE owner_id = ${userId}
      LIMIT 1
    `);
    return rows.length > 0;
  } catch {
    return false;
  }
}

async function fanoutRowsForUser(
  db: SqlClient,
  userId: string,
  tableMaps: UserAuthRows
): Promise<Record<string, QueryRow[]> | null> {
  if (
    tableMaps['auth_account_devices'] !== undefined &&
    (await hasDeletionReceiptsFor(db, userId))
  ) {
    return null;
  }
  const rows: Record<string, QueryRow[]> = {};
  for (const [table, rowMap] of Object.entries(tableMaps)) {
    rows[table] = [...rowMap.values()];
  }
  return fanoutRowsWithinCap(rows) ? rows : null;
}

export async function authRowsByTopic(args: {
  readonly db: SqlClient;
  readonly captures: readonly WriteCaptureSnapshot[];
  readonly userIds: readonly string[];
  readonly excludedUserIds?: readonly string[];
}): Promise<ReadonlyMap<string, Record<string, QueryRow[]>>> {
  const byUser = collectCapturedAuthRows(args.captures);
  if (byUser === null || byUser.size === 0) return new Map();
  const excluded = new Set(args.excludedUserIds ?? []);
  const out = new Map<string, Record<string, QueryRow[]>>();
  for (const userId of new Set(args.userIds)) {
    const tableMaps =
      userId.length === 0 || excluded.has(userId)
        ? undefined
        : byUser.get(userId);
    if (tableMaps === undefined) continue;
    const rows = await fanoutRowsForUser(args.db, userId, tableMaps);
    if (rows !== null) out.set(`user:${userId}`, rows);
  }
  return out;
}
