import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import type { OwnerRequest } from '@platform/matchmaking-shared/identity';
import type {
  JoinResult,
  LeaveResult,
  UpdateFormulasResult,
} from '@platform/matchmaking-shared/types';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql, { join } from '@platform/sql-shared/sql';
import { parseJsonValue } from './matchmaker-internals';
import {
  hasPostgresRowLocking,
  lockOwnerRowForUpdate,
  lockOwnerRowsForUpdate,
} from './owner-lock';
import { isRecord } from './wire-values';

export type OwnerRow = {
  readonly current_id: string | null;
  readonly available: boolean | number;
};

function readOwnerRow(tx: SqlTx, ownerId: string): Promise<OwnerRow[]> {
  return hasPostgresRowLocking(tx)
    ? lockOwnerRowForUpdate<OwnerRow>(tx, ownerId)
    : tx.query(sql<OwnerRow>`
        SELECT current_id, available FROM matchmaking_owners WHERE id = ${ownerId}`);
}

function readOwnerIds(
  tx: SqlTx,
  unique: readonly string[]
): Promise<{ readonly id: string }[]> {
  return hasPostgresRowLocking(tx)
    ? lockOwnerRowsForUpdate(tx, unique)
    : tx.query(sql<{ readonly id: string }>`
        SELECT id FROM matchmaking_owners WHERE id IN (${join(unique)})`);
}

export async function lockOwner(
  tx: SqlTx,
  ownerId: string,
  iso: string
): Promise<OwnerRow> {
  assert.nonEmptyString(ownerId, 'matchmaking: ownerId required');
  const existing = await readOwnerRow(tx, ownerId);
  if (existing[0] !== undefined) return existing[0];
  const inserted = await tx.query(sql<OwnerRow>`
    INSERT INTO matchmaking_owners (id, current_id, available, created_at, updated_at, deleted_at)
    VALUES (${ownerId}, ${null}, ${true}, ${iso}, ${iso}, ${null})
    ON CONFLICT (id) DO NOTHING
    RETURNING current_id, available`);
  if (inserted[0] !== undefined) return inserted[0];
  const rows = await readOwnerRow(tx, ownerId);
  assert.defined(rows[0], 'matchmaking: owner lookup did not return a row');
  return rows[0];
}

export async function lockOwners(
  tx: SqlTx,
  owners: readonly string[],
  iso: string
): Promise<boolean> {
  const unique: readonly string[] = [...new Set(owners)].sort();
  if (unique.length === 0) return false;
  if (unique.length === 1) {
    const ownerId = present(unique[0], 'unique[0]');
    const existing = await readOwnerRow(tx, ownerId);
    if (existing[0] !== undefined) return false;
    await lockOwner(tx, ownerId, iso);
    return true;
  }
  const existing = await readOwnerIds(tx, unique);
  const found = new Set(existing.map((row) => row.id));
  const missing: readonly string[] = unique.filter((id) => !found.has(id));
  if (missing.length === 0) return false;
  await tx.query(sql<{ readonly id: string }>`
    INSERT INTO matchmaking_owners (id, current_id, available, created_at, updated_at, deleted_at)
    VALUES ${join(
      missing.map(
        (id) => sql`(${id}, ${null}, ${true}, ${iso}, ${iso}, ${null})`
      )
    )}
    ON CONFLICT (id) DO NOTHING
    RETURNING id`);
  if (hasPostgresRowLocking(tx)) await lockOwnerRowsForUpdate(tx, unique);
  return true;
}

export function isJoinResult(value: unknown): value is JoinResult {
  if (!isRecord(value)) return false;
  const { participantId, outcome } = value;
  return (
    (participantId === null || typeof participantId === 'string') &&
    (outcome === 'started' ||
      outcome === 'already_waiting' ||
      outcome === 'unavailable')
  );
}

export function isLeaveResult(value: unknown): value is LeaveResult {
  if (!isRecord(value)) return false;
  const { removed } = value;
  return typeof removed === 'boolean';
}

export function isUpdateFormulasResult(
  value: unknown
): value is UpdateFormulasResult {
  if (!isRecord(value)) return false;
  const { updated } = value;
  return typeof updated === 'boolean';
}

export async function readReceipt<T>(
  tx: SqlTx,
  input: OwnerRequest,
  kind: string,
  isResult: (value: unknown) => value is T
): Promise<T | undefined> {
  assert.nonEmptyString(input.requestId, 'matchmaking: requestId required');
  const rows = await tx.query(sql<{ kind: string; result: unknown }>`
    SELECT kind, result FROM matchmaking_requests
    WHERE owner_id = ${input.ownerId} AND request_id = ${input.requestId}`);
  const row = rows[0];
  if (row === undefined) return undefined;
  assert.ok(
    row.kind === kind,
    'matchmaking: requestId belongs to a different command'
  );
  const result = parseJsonValue(row.result);
  assert.ok(
    isResult(result),
    'matchmaking: stored receipt has an unexpected shape',
    { kind }
  );
  return result;
}

export async function writeReceipt(
  tx: SqlTx,
  args: {
    readonly input: OwnerRequest;
    readonly kind: string;
    readonly result: unknown;
    readonly iso: string;
  }
): Promise<void> {
  await tx.run(sql<void>`
    INSERT INTO matchmaking_requests (id, owner_id, request_id, kind, result, created_at, updated_at, deleted_at)
    VALUES (${JSON.stringify([args.input.ownerId, args.input.requestId])}, ${args.input.ownerId},
      ${args.input.requestId}, ${args.kind}, ${JSON.stringify(args.result)}, ${args.iso}, ${args.iso}, ${null})`);
}

export async function changeAvailability(
  tx: SqlTx,
  args: {
    readonly ownerId: string;
    readonly available: boolean;
    readonly nowMs: number;
  }
): Promise<void> {
  const iso = new Date(args.nowMs).toISOString();
  assert.nonEmptyString(args.ownerId, 'matchmaking: ownerId required');
  const writes: Promise<unknown>[] = [
    tx.run(sql<void>`INSERT INTO matchmaking_owners (id, current_id, available, created_at, updated_at, deleted_at)
      VALUES (${args.ownerId}, ${null}, ${args.available}, ${iso}, ${iso}, ${null})
      ON CONFLICT (id) DO UPDATE SET available = excluded.available, updated_at = excluded.updated_at`),
  ];
  if (!args.available) {
    writes.push(
      tx.run(sql<void>`UPDATE matchmaking_waiting SET deleted_at = ${iso}, updated_at = ${iso}, ended_at = ${args.nowMs}
        WHERE owner_id = ${args.ownerId} AND deleted_at IS NULL`)
    );
  }
  await Promise.allSettled(writes);
  await Promise.all(writes);
}

export async function changeAvailabilities(
  tx: SqlTx,
  args: {
    readonly ownerIds: readonly string[];
    readonly available: boolean;
    readonly nowMs: number;
  }
): Promise<void> {
  const owners: readonly string[] = [...new Set(args.ownerIds)].sort();
  if (owners.length === 0) return;
  const iso = new Date(args.nowMs).toISOString();
  const values = owners.map(
    (id) => sql`(${id}, ${null}, ${args.available}, ${iso}, ${iso}, ${null})`
  );
  const writes: Promise<unknown>[] = [
    tx.run(sql<void>`INSERT INTO matchmaking_owners (id, current_id, available, created_at, updated_at, deleted_at)
      VALUES ${join(values)}
      ON CONFLICT (id) DO UPDATE SET available = excluded.available, updated_at = excluded.updated_at`),
  ];
  if (!args.available) {
    writes.push(
      tx.run(sql<void>`UPDATE matchmaking_waiting SET deleted_at = ${iso}, updated_at = ${iso}, ended_at = ${args.nowMs}
        WHERE owner_id IN (${join(owners)}) AND deleted_at IS NULL`)
    );
  }
  await Promise.allSettled(writes);
  await Promise.all(writes);
}

export async function changeRestriction(
  tx: SqlTx,
  args: {
    readonly ownerA: string;
    readonly ownerB: string;
    readonly restricted: boolean;
    readonly nowMs: number;
  }
): Promise<void> {
  const iso = new Date(args.nowMs).toISOString();
  const owners = [args.ownerA, args.ownerB].sort();
  const ownerA = present(owners[0], 'owners[0]');
  const ownerB = present(owners[1], 'owners[1]');
  await lockOwners(tx, owners, iso);
  await tx.run(sql<void>`
    INSERT INTO matchmaking_restrictions (id, owner_a, owner_b, restricted, created_at, updated_at, deleted_at)
    VALUES (${JSON.stringify(owners)}, ${ownerA}, ${ownerB}, ${args.restricted}, ${iso}, ${iso}, ${null})
    ON CONFLICT (id) DO UPDATE SET restricted = excluded.restricted, updated_at = excluded.updated_at`);
}
