import { assert } from '@platform/assert-shared/singleton';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql, { join } from '@platform/sql-shared/sql';
import type { Mutation } from '@platform/sync-engine-shared/mutations-types';
import type { StoredMutation } from './stored-mutation-rows';

export const LONGEST_WAIT_MS = 300_000;
export const MAX_SENT_TOGETHER = 16;
const MAX_URGENT_TOGETHER = 2;

export function waitsUntil<A>(
  mutation: Mutation<A>,
  args: A,
  nowMs: number
): string | null {
  const waitsMs = mutation.sharedLater?.waitsMs(args) ?? 0;
  assert.nonNegativeInteger(waitsMs, `${mutation.name}: a wait is whole ms`);
  assert.ok(
    waitsMs <= LONGEST_WAIT_MS,
    `${mutation.name}: no change waits longer than ${String(LONGEST_WAIT_MS)} ms`
  );
  return waitsMs === 0 ? null : new Date(nowMs + waitsMs).toISOString();
}

type Waited = Pick<StoredMutation, 'waits_until'>;

function hasWaited(row: Waited): boolean {
  return row.waits_until !== undefined && row.waits_until !== null;
}

function restOf(row: Waited, nowMs: number): number {
  if (!hasWaited(row)) return 0;
  const rest = Date.parse(row.waits_until ?? '') - nowMs;
  return rest > 0 && rest <= LONGEST_WAIT_MS ? rest : 0;
}

export function restMs(rows: readonly StoredMutation[], nowMs: number): number {
  if (rows.length === 0 || rows.length >= MAX_SENT_TOGETHER) return 0;
  return Math.min(...rows.map((row) => restOf(row, nowMs)));
}

export function sentTogether(
  rows: readonly StoredMutation[]
): readonly StoredMutation[] {
  let urgent = 0;
  const together: StoredMutation[] = [];
  for (const row of rows) {
    if (!hasWaited(row)) urgent += 1;
    if (urgent > MAX_URGENT_TOGETHER) break;
    together.push(row);
  }
  return together;
}

export type SentChange = Waited & Pick<StoredMutation, 'id' | 'created_at'>;

export function sendableSince(row: SentChange, nowMs: number): number {
  const made = hasWaited(row) ? nowMs : Date.parse(row.created_at);
  return Number.isFinite(made) ? made : 0;
}

type Sealed = Pick<StoredMutation, 'id' | 'args' | 'created_at'>;

export async function sealChanges(
  db: Pick<SqlClient, 'query'>,
  rows: readonly StoredMutation[]
): Promise<readonly StoredMutation[]> {
  const waited = rows.filter(hasWaited);
  if (waited.length === 0) return rows;
  const sealed = await db.query(sql<Sealed>`
    UPDATE sync_engine_mutations SET waits_until = NULL
    WHERE id IN (${join(waited.map((row) => sql`${row.id}`))})
    RETURNING id, args, created_at
  `);
  const byId = new Map(sealed.map((row) => [row.id, row]));
  const sent = rows.filter((row) => !hasWaited(row) || byId.has(row.id));
  assert.equals(
    sealed.length,
    sent.filter(hasWaited).length,
    'every change is closed before it is sent'
  );
  return sent.map((row) => ({ ...row, ...byId.get(row.id) }));
}

export async function endWaiting(
  db: Pick<SqlClient, 'run'>,
  clientId: string,
  nowMs: number
): Promise<boolean> {
  const now = new Date(nowMs).toISOString();
  const { changes } = await db.run(sql`
    UPDATE sync_engine_mutations SET waits_until = ${now}
    WHERE client_id = ${clientId} AND deleted_at IS NULL AND waits_until > ${now}
  `);
  return changes > 0;
}
