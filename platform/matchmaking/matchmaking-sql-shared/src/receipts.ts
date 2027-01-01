import { assert } from '@platform/assert-shared/singleton';
import type { OwnerRequest } from '@platform/matchmaking-shared/identity';
import type {
  JoinResult,
  LeaveResult,
  UpdateFormulasResult,
} from '@platform/matchmaking-shared/types';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import {
  bumpRequestReadVersion,
  requestReadSharing,
} from '@platform/sql-client-shared/statement-cache';
import sql from '@platform/sql-shared/sql';
import { parseJsonValue } from './matchmaker-internals';
import { isRecord } from './wire-values';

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

export class RequestIdReused extends Error {}

type ReceiptRow = { readonly kind: string; readonly result: unknown };

function receiptScopeKey(ownerId: string, requestId: string): string {
  return `matchmaking-receipt:${JSON.stringify([ownerId, requestId])}`;
}

function isReceiptRow(value: unknown): value is ReceiptRow {
  return (
    isRecord(value) && typeof value['kind'] === 'string' && 'result' in value
  );
}

export async function readReceipt<T>(
  tx: SqlTx,
  input: OwnerRequest,
  kind: string,
  isResult: (value: unknown) => value is T
): Promise<T | undefined> {
  assert.nonEmptyString(input.requestId, 'matchmaking: requestId required');
  const key = receiptScopeKey(input.ownerId, input.requestId);
  const rows = await requestReadSharing.shareRows(tx, key, key, () =>
    tx.query(sql<ReceiptRow>`
      SELECT kind, result FROM matchmaking_requests
      WHERE owner_id = ${input.ownerId} AND request_id = ${input.requestId}`)
  );
  const row = rows[0];
  if (row === undefined) return undefined;
  assert.ok(
    isReceiptRow(row),
    'matchmaking: stored receipt row has an unexpected shape',
    { kind }
  );
  if (row.kind !== kind)
    throw new RequestIdReused(
      `matchmaking: this requestId belongs to a ${row.kind}, not to a ${kind}`
    );
  const result = parseJsonValue(row.result);
  assert.ok(
    isResult(result),
    'matchmaking: stored receipt has an unexpected shape',
    { kind }
  );
  return result;
}

type ReceiptWrite = {
  readonly input: OwnerRequest;
  readonly kind: string;
  readonly result: unknown;
  readonly iso: string;
};

export function invalidateReceipt(tx: SqlTx, input: OwnerRequest): void {
  bumpRequestReadVersion(tx, receiptScopeKey(input.ownerId, input.requestId));
}

function receiptInsert(args: ReceiptWrite) {
  return sql<void>`
    INSERT INTO matchmaking_requests (id, owner_id, request_id, kind, result, created_at, updated_at, deleted_at)
    VALUES (${JSON.stringify([args.input.ownerId, args.input.requestId])}, ${args.input.ownerId},
      ${args.input.requestId}, ${args.kind}, ${JSON.stringify(args.result)}, ${args.iso}, ${args.iso}, ${null})`;
}

export async function writeReceipt(
  tx: SqlTx,
  args: ReceiptWrite
): Promise<void> {
  await tx.run(receiptInsert(args));
  invalidateReceipt(tx, args.input);
}

export async function tryWriteReceipt(
  tx: SqlTx,
  args: ReceiptWrite
): Promise<boolean> {
  const inserted = await tx.run(
    sql<void>`${receiptInsert(args)} ON CONFLICT (owner_id, request_id) DO NOTHING`
  );
  invalidateReceipt(tx, args.input);
  return inserted.changes === 1;
}
