import { assert } from '@platform/assert-shared/singleton';
import type { OwnerRequest } from '@platform/matchmaking-shared/identity';
import type {
  JoinResult,
  LeaveResult,
  UpdateFormulasResult,
} from '@platform/matchmaking-shared/types';
import type { SqlTx } from '@platform/sql-client-shared/interface';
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
