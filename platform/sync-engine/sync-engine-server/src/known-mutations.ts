import { assert } from '@platform/assert-shared/singleton';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql, { bulk, join } from '@platform/sql-shared/sql';
import { sha256Hex } from '@platform/sync-engine-shared/canonical';
import { managedUpdatedAtIso } from '@platform/sync-engine-shared/managed-columns';
import { mutationAppliedId } from '@platform/sync-engine-shared/tables';
import type { MutationRow } from './replay-mutation';

const DAY_MS = 86_400_000;
const CLOCK_SLACK_MS = 5 * 60_000;
const LONGEST_CLOCK_LEAD_MS = 400 * DAY_MS;

// Safe at 48h: leaves a full 24h buffer above mayOutliveItsReceipt's 24h fast
// path (plus 5m clock slack), keeps write rejections 48h, and preserves applied
// mutation idempotency for 13 months in sync_engine_known_mutations.
export const RECEIPT_KEPT_MS = 2 * DAY_MS;
const MONTHS_KNOWN = 13;
export const CHANGES_KNOWN_PER_MONTH = 20_000;

const KEY_LENGTH = 12;
const MONTH_LENGTH = 'yyyy-mm'.length;

type Reads = Pick<SqlClient, 'query'>;
type Writes = Pick<SqlClient, 'run'>;
type SentMutation = Pick<MutationRow, 'id' | 'clientId'>;

type ForgottenReceipt = {
  id: string;
  client_id: string;
  status: string;
  created_at: string;
};

type Batch = { readonly nowMs: number; readonly limit: number };

function keyOf(mutationId: string): string {
  return sha256Hex(mutationId).slice(0, KEY_LENGTH);
}

function holdsKey(keys: string, key: string): boolean {
  assert.equals(keys.length % KEY_LENGTH, 0, 'known changes are whole keys');
  const known = keys.length / KEY_LENGTH;
  for (let index = 0; index < known; index += 1)
    if (keys.startsWith(key, index * KEY_LENGTH)) return true;
  return false;
}

function monthOf(ms: number): string {
  return new Date(ms).toISOString().slice(0, MONTH_LENGTH);
}

function monthsBefore(nowMs: number, months: number): string {
  const now = new Date(nowMs);
  return monthOf(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - months));
}

function knownRowId(month: string, clientId: string): string {
  return `${month}:${clientId}`;
}

function knownRowIds(clientId: string, nowMs: number): readonly string[] {
  const looked = MONTHS_KNOWN + 1;
  assert.inRange(looked, 2, 24, 'only a few months are looked up');
  return Array.from({ length: looked }, (_, months) =>
    knownRowId(monthsBefore(nowMs, months), clientId)
  );
}

export function mayOutliveItsReceipt(
  createdAt: string,
  nowMs: number
): boolean {
  const ageMs = nowMs - Date.parse(createdAt);
  return !(ageMs >= -CLOCK_SLACK_MS && ageMs <= DAY_MS);
}

export function receiptKeptFrom(createdAt: string, nowMs: number): string {
  const claimedMs = Date.parse(createdAt);
  const latestMs = nowMs + LONGEST_CLOCK_LEAD_MS;
  const isAhead = claimedMs > nowMs && claimedMs <= latestMs;
  return new Date(isAhead ? claimedMs : nowMs).toISOString();
}

export async function isSettledMutation(
  db: Reads,
  mutation: SentMutation,
  nowMs: number
): Promise<boolean> {
  const months: readonly string[] = knownRowIds(mutation.clientId, nowMs);
  const rows = await db.query(sql<{ source: string; keys: string }>`
    SELECT 'receipt' AS source, '' AS keys
      FROM sync_engine_mutations_applied
     WHERE id = ${mutationAppliedId(mutation.id)}
    UNION ALL
    SELECT 'month' AS source, keys
      FROM sync_engine_known_mutations
     WHERE id IN (${join(months)})
  `);
  const key = keyOf(mutation.id);
  return rows.some(
    ({ source, keys }) => source === 'receipt' || holdsKey(keys, key)
  );
}

async function rememberApplied(
  tx: Writes,
  receipts: readonly ForgottenReceipt[],
  nowIso: string
): Promise<void> {
  const known = new Map<string, string>();
  for (const { id, client_id, status, created_at } of receipts) {
    if (status === 'rejected') continue;
    const row = knownRowId(monthOf(Date.parse(created_at)), client_id);
    known.set(row, `${known.get(row) ?? ''}${keyOf(id)}`);
  }
  if (known.size === 0) return;
  await tx.run(sql`
    INSERT INTO sync_engine_known_mutations (
      id, keys, created_at, updated_at, deleted_at
    )
    VALUES ${bulk([...known].map(([id, keys]) => [id, keys, nowIso, nowIso, null]))}
    ON CONFLICT (id) DO UPDATE
       SET keys = sync_engine_known_mutations.keys || excluded.keys,
           updated_at = excluded.updated_at
     WHERE LENGTH(sync_engine_known_mutations.keys)
           < ${KEY_LENGTH * CHANGES_KNOWN_PER_MONTH}
  `);
}

async function forgetRefusals(
  tx: Writes,
  receipts: readonly ForgottenReceipt[]
): Promise<void> {
  const refused: readonly string[] = receipts
    .filter(({ status }) => status === 'rejected')
    .map(({ id }) => id);
  if (refused.length === 0) return;
  await tx.run(sql`
    DELETE FROM sync_engine_write_rejections
     WHERE sync_engine_write_rejections.mutation_id
           IN (${join(refused)})
  `);
}

export async function forgetSettledReceipts(
  db: SqlClient,
  { nowMs, limit }: Batch
): Promise<number> {
  assert.positiveInteger(limit, 'receipt prune limit must be positive');
  const cutoff = new Date(nowMs - RECEIPT_KEPT_MS).toISOString();
  return db.transaction(async (tx) => {
    const receipts = await tx.query(sql<ForgottenReceipt>`
      DELETE FROM sync_engine_mutations_applied
       WHERE sync_engine_mutations_applied.id IN (
         SELECT a.id
           FROM sync_engine_mutations_applied AS a
          WHERE a.created_at <= ${cutoff}
            AND a.updated_at <= ${cutoff}
          ORDER BY a.created_at, a.id
          LIMIT ${limit}
       )
      RETURNING sync_engine_mutations_applied.id,
                sync_engine_mutations_applied.client_id,
                sync_engine_mutations_applied.status,
                sync_engine_mutations_applied.created_at
    `);
    await rememberApplied(tx, receipts, new Date(nowMs).toISOString());
    await forgetRefusals(tx, receipts);
    return receipts.length;
  });
}

export async function forgetOldestMonths(
  db: Reads,
  { nowMs, limit }: Batch
): Promise<number> {
  assert.positiveInteger(limit, 'month prune limit must be positive');
  const oldestKept = monthsBefore(nowMs, MONTHS_KNOWN);
  const forgotten = await db.query(sql<{ id: string }>`
    DELETE FROM sync_engine_known_mutations
     WHERE sync_engine_known_mutations.id IN (
       SELECT k.id
         FROM sync_engine_known_mutations AS k
        WHERE k.id < ${oldestKept}
        ORDER BY k.id
        LIMIT ${limit}
     )
    RETURNING sync_engine_known_mutations.id
  `);
  return forgotten.length;
}

export async function pruneMutationArtifacts(
  db: Pick<SqlClient, 'run'>,
  olderThanMs: number,
  now: Date
): Promise<void> {
  const cutoff = new Date(now.getTime() - olderThanMs).toISOString();
  const updatedAt = managedUpdatedAtIso(() => now.getTime());
  await db.run(sql`
    UPDATE sync_engine_write_rejections
    SET deleted_at = ${updatedAt}, updated_at = ${updatedAt}
    WHERE acknowledged = ${1}
      AND deleted_at IS NULL
      AND created_at < ${cutoff}
  `);
}
