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
import type { SqlTx } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';
import {
  type MutationAuthorizeCtx,
  MutationError,
} from '@pkgs/sync-engine-shared-ts/mutations-types';
import { isoAt } from './records';

type OwnershipRow = {
  id: string;
  device_id: string | null;
  worker_id: string | null;
  lease_until: string | null;
};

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
  const rows = await ownershipRows(db, accountId);
  return rows[0] ?? null;
}

function admitted(row: OwnershipRow, deviceId: string, nowMs: number): boolean {
  return (
    row.device_id === deviceId &&
    row.worker_id !== null &&
    Date.parse(row.lease_until ?? '') > nowMs
  );
}

export async function authorizeSyntheticPopulationSession(
  ctx: SessionAdmissionCtx
): Promise<void> {
  if (ctx.accountId === null || ctx.synthetic === false) return;
  const accountId = ctx.accountId;
  const prefetched = takeLinkedPopulationOwnershipLock(ctx.db);
  const rows =
    prefetched !== undefined
      ? await shareLockedPopulationOwnership(
          ctx.db,
          accountId,
          () => prefetched
        )
      : await (getLockedPopulationOwnership(ctx.db, accountId) ??
          ownershipRows(ctx.db, accountId));
  const row = ownershipRowOf(rows[0]);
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
  return [`session-until:${Date.parse(row.lease_until ?? isoAt(0))}`];
}
