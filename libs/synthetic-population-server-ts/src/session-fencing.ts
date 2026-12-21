import { sessionAccountId } from '@libs/auth-shared-ts/auth-context';
import { UnauthorizedError } from '@libs/auth-shared-ts/unauthorized-error';
import type {
  RoomGrantsCtx,
  SessionAdmissionCtx,
} from '@libs/sub-shared-ts/server';
import {
  getLockedPopulationOwnership,
  shareLockedPopulationOwnership,
  takeLinkedPopulationOwnershipLock,
} from '@pkgs/auth-root-shared-ts/population-ownership-prefetch';
import type {
  SqlClient,
  SqlTx,
} from '@pkgs/sql-client-root-shared-ts/interface';
import {
  getRequestReadScope,
  type RequestReadScope,
  requestReadVersion,
} from '@pkgs/sql-client-root-shared-ts/statement-cache';
import sql from '@pkgs/sql-root-shared-ts/sql';
import {
  type MutationAuthorizeCtx,
  MutationError,
} from '@pkgs/sync-engine-shared-ts/mutations-types';
import { isoAt } from './records';

type OwnershipRow = {
  id: string;
  account_id?: string | null;
  device_id: string | null;
  worker_id: string | null;
  lease_until: string | Date | null;
};

const POPULATION_OWNERSHIP_CACHE_KEY = 'population-ownership';

type PrefetchedOwnershipEntry = {
  readonly version: number;
  readonly promise: Promise<readonly OwnershipRow[] | null>;
};

const prefetchedOwnershipCaches = new WeakMap<
  RequestReadScope,
  PrefetchedOwnershipEntry
>();

function nullableString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function nullableTimestamp(value: unknown): string | null {
  if (typeof value === 'string') return value;
  if (value instanceof Date) return value.toISOString();
  return null;
}

function ownershipRowOf(
  row: Record<string, unknown> | undefined
): OwnershipRow | null {
  if (row === undefined || typeof row['id'] !== 'string') return null;
  return {
    id: row['id'],
    device_id: nullableString(row['device_id']),
    worker_id: nullableString(row['worker_id']),
    lease_until: nullableTimestamp(row['lease_until']),
  };
}

export function prefetchLinkedPopulationOwnership(
  tx: Pick<SqlClient, 'query'>,
  session: { readonly tokenHash: string; readonly provider: string }
): void {
  const scope = getRequestReadScope(tx);
  if (scope === undefined) return;
  const version = requestReadVersion(scope, POPULATION_OWNERSHIP_CACHE_KEY);
  const promise = tx
    .query(sql<OwnershipRow>`
      SELECT pu.id, pu.account_id, pu.device_id, pu.worker_id, pu.lease_until
      FROM population_users pu
      WHERE pu.account_id = (
        SELECT ea.user_id
        FROM idp_sessions s
        INNER JOIN idp_users u ON u.id = s.user_id
        LEFT JOIN auth_external_accounts ea
          ON ea.provider = ${session.provider}
         AND ea.external_id = s.user_id
        LEFT JOIN auth_users au ON au.id = ea.user_id
        WHERE s.token_hash = ${session.tokenHash}
          AND s.deleted_at IS NULL
          AND u.deleted_at IS NULL
        ORDER BY s.id, ea.id, au.id
        LIMIT 1
      )
        AND pu.deleted_at IS NULL
      LIMIT 1
    `)
    .then(
      (rows): readonly OwnershipRow[] | null => rows,
      () => null
    );
  prefetchedOwnershipCaches.set(scope, { version, promise });
}

async function readPrefetchedOwnership(
  db: SqlTx,
  accountId: string
): Promise<OwnershipRow | null | undefined> {
  const scope = getRequestReadScope(db);
  if (scope === undefined) return undefined;
  const cached = prefetchedOwnershipCaches.get(scope);
  if (cached === undefined) return undefined;
  if (
    cached.version !== requestReadVersion(scope, POPULATION_OWNERSHIP_CACHE_KEY)
  ) {
    return undefined;
  }
  const rows = await cached.promise;
  if (rows === null) return undefined;
  const match = rows.find((row) => row.account_id === accountId);
  return match ?? null;
}

function ownershipRows(
  db: SqlTx,
  accountId: string
): Promise<readonly OwnershipRow[]> {
  return db.query(
    sql<OwnershipRow>`SELECT id, device_id, worker_id, lease_until FROM population_users WHERE account_id = ${accountId} AND deleted_at IS NULL`
  );
}

function lockOwnershipRows(
  db: SqlTx,
  accountId: string
): Promise<readonly OwnershipRow[]> {
  return db.query(
    sql<OwnershipRow>`UPDATE population_users SET updated_at = updated_at WHERE account_id = ${accountId} AND deleted_at IS NULL RETURNING id, device_id, worker_id, lease_until`
  );
}

async function ownership(
  db: SqlTx,
  accountId: string | null
): Promise<OwnershipRow | null> {
  if (accountId === null) return null;
  const prefetched = await readPrefetchedOwnership(db, accountId);
  if (prefetched !== undefined) return prefetched;
  const rows = await ownershipRows(db, accountId);
  return rows[0] ?? null;
}

function leaseUntilMs(value: OwnershipRow['lease_until']): number {
  if (value instanceof Date) return value.getTime();
  return Date.parse(value ?? '');
}

function admitted(row: OwnershipRow, deviceId: string, nowMs: number): boolean {
  return (
    row.device_id === deviceId &&
    row.worker_id !== null &&
    leaseUntilMs(row.lease_until) > nowMs
  );
}

export async function authorizeSyntheticPopulationSession(
  ctx: SessionAdmissionCtx
): Promise<void> {
  if (ctx.accountId === null || ctx.synthetic === false) return;
  const accountId = ctx.accountId;
  const prefetchedLock = takeLinkedPopulationOwnershipLock(ctx.db);
  let row: OwnershipRow | null;
  if (prefetchedLock !== undefined) {
    const rows = await shareLockedPopulationOwnership(
      ctx.db,
      accountId,
      () => prefetchedLock
    );
    row = ownershipRowOf(rows[0]);
  } else {
    const locked = getLockedPopulationOwnership(ctx.db, accountId);
    if (locked !== undefined) {
      row = ownershipRowOf((await locked)[0]);
    } else {
      const prefetchedRead = await readPrefetchedOwnership(ctx.db, accountId);
      row =
        prefetchedRead !== undefined
          ? prefetchedRead
          : ownershipRowOf((await ownershipRows(ctx.db, accountId))[0]);
    }
  }
  if (row !== null && !admitted(row, ctx.deviceId, ctx.nowMs))
    throw new UnauthorizedError('Session ownership expired');
}

export async function authorizeSyntheticPopulationMutation(
  ctx: MutationAuthorizeCtx
): Promise<void> {
  const accountId = sessionAccountId(ctx.env);
  if (accountId === null || ctx.env.synthetic === false) return;
  const prefetched = takeLinkedPopulationOwnershipLock(ctx.tx);
  const rows = await shareLockedPopulationOwnership(
    ctx.tx,
    accountId,
    prefetched !== undefined
      ? () => prefetched
      : () => lockOwnershipRows(ctx.tx, accountId)
  );
  const row = ownershipRowOf(rows[0]);
  if (
    row !== null &&
    !admitted(row, ctx.env.deviceId, ctx.serverNow().getTime())
  )
    throw new MutationError(
      'SESSION_OWNERSHIP_EXPIRED',
      'Session ownership expired'
    );
}
export async function syntheticPopulationRoomGrants(
  ctx: RoomGrantsCtx
): Promise<readonly string[]> {
  const row = await ownership(ctx.db, ctx.actor.accountId);
  if (row === null) return [];
  if (!admitted(row, ctx.actor.deviceId, ctx.nowMs))
    throw new UnauthorizedError('Session ownership expired');
  return [
    `session-until:${
      row.lease_until === null
        ? Date.parse(isoAt(0))
        : leaseUntilMs(row.lease_until)
    }`,
  ];
}
