import { assert } from '@platform/assert-shared/singleton';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql, { bulk, join, type Sql } from '@platform/sql-shared/sql';
import { sha256Hex } from '@platform/sync-engine-shared/canonical';
import { managedUpdatedAtIso } from '@platform/sync-engine-shared/managed-columns';
import { mutationAppliedId } from '@platform/sync-engine-shared/tables';
import {
  accountScopeId,
  knownBucketRowId,
  MAX_KNOWN_BUCKETS_PER_MONTH,
} from './known-mutation-buckets';
import type { MutationRow } from './replay-mutation';

const DAY_MS = 86_400_000;
const CLOCK_SLACK_MS = 5 * 60_000;
const LONGEST_CLOCK_LEAD_MS = 400 * DAY_MS;

export const RECEIPT_KEPT_MS = 7 * DAY_MS;
const MONTHS_KNOWN = 13;
export const CHANGES_KNOWN_PER_MONTH = 20_000;

const KEY_LENGTH = 12;
const MAX_KEYS_LENGTH = KEY_LENGTH * CHANGES_KNOWN_PER_MONTH;
const MONTH_LENGTH = 'yyyy-mm'.length;

type Reads = Pick<SqlClient, 'query'>;
type Writes = Pick<SqlClient, 'run'>;
type SentMutation = Pick<MutationRow, 'id' | 'clientId'> & {
  readonly accountId?: string | null;
};

type ForgottenReceipt = {
  id: string;
  mutation_id: string;
  client_id: string;
  queue_id: string | null;
  seq: number;
  status: string;
  created_at: string;
  deleted_at: string | null;
};

type KnownGroup = {
  readonly month: string;
  readonly clientId: string;
  readonly baseId: string;
  readonly entries: { readonly receiptId: string; readonly key: string }[];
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

const BUCKET_SUFFIXES_SQL = sql`SELECT '' AS s UNION ALL SELECT '#1' UNION ALL SELECT '#2' UNION ALL SELECT '#3'`;

function knownMonthPrefixes(nowMs: number): readonly string[] {
  const looked = MONTHS_KNOWN + 1;
  assert.inRange(looked, 2, 24, 'only a few months are looked up');
  const prefixes: string[] = [];
  for (let months = 0; months < looked; months += 1) {
    const month = monthsBefore(nowMs, months);
    prefixes.push(`${month}:`);
  }
  return prefixes;
}

export function knownRowIds(
  clientId: string,
  nowMs: number
): readonly string[] {
  const ids: string[] = [];
  for (const prefix of knownMonthPrefixes(nowMs)) {
    const month = prefix.slice(0, MONTH_LENGTH);
    for (let bucket = 0; bucket < MAX_KNOWN_BUCKETS_PER_MONTH; bucket += 1) {
      ids.push(knownBucketRowId(month, clientId, bucket));
    }
  }
  return ids;
}

export function knownBucketsFromSql(
  deviceId: string,
  accountId: string | null | undefined,
  nowMs: number
): Sql<void> {
  assert.equals(
    MAX_KNOWN_BUCKETS_PER_MONTH,
    4,
    'bucket suffix literals must match MAX_KNOWN_BUCKETS_PER_MONTH'
  );
  const monthRows = join(
    knownMonthPrefixes(nowMs).map(
      (prefix) => sql`SELECT CAST(${prefix} AS text) AS p`
    ),
    ' UNION ALL '
  );
  const scopeRows =
    accountId === undefined || accountId === null
      ? sql`SELECT CAST(${deviceId} AS text) AS scope`
      : sql`SELECT CAST(${deviceId} AS text) AS scope UNION ALL SELECT CAST(${accountScopeId(accountId)} AS text)`;
  return sql`(${monthRows}) AS m
    CROSS JOIN (${BUCKET_SUFFIXES_SQL}) AS b
    CROSS JOIN (${scopeRows}) AS sc
    INNER JOIN sync_engine_known_mutations AS k
            ON k.id = m.p || sc.scope || b.s`;
}

export function knownLookupRowIds(
  deviceId: string,
  accountId: string | null | undefined,
  nowMs: number
): readonly string[] {
  const deviceIds = knownRowIds(deviceId, nowMs);
  if (accountId === undefined || accountId === null) return deviceIds;
  return [...deviceIds, ...knownRowIds(accountScopeId(accountId), nowMs)];
}

export function knownKeyLikePattern(mutationId: string): string {
  const key = keyOf(mutationId);
  assert.ok(/^[0-9a-f]{12}$/.test(key), 'known key must be lowercase hex');
  return `%${key}%`;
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
  const knownFrom = knownBucketsFromSql(
    mutation.clientId,
    mutation.accountId,
    nowMs
  );
  const rows = await db.query(sql<{ source: string; keys: string }>`
    SELECT 'receipt' AS source, '' AS keys
      FROM sync_engine_mutations_applied
     WHERE id = ${mutationAppliedId(mutation.id)}
    UNION ALL
    SELECT 'month' AS source, k.keys
      FROM ${knownFrom}
  `);
  const key = keyOf(mutation.id);
  return rows.some(
    ({ source, keys }) => source === 'receipt' || holdsKey(keys, key)
  );
}

async function upsertKnownRows(
  tx: Reads,
  rows: readonly (readonly [string, string, string])[]
): Promise<ReadonlySet<string>> {
  if (rows.length === 0) return new Set();
  const written = await tx.query(sql<{ id: string }>`
    INSERT INTO sync_engine_known_mutations (
      id, keys, created_at, updated_at, deleted_at
    )
    VALUES ${bulk(rows.map(([id, keys, nowIso]) => [id, keys, nowIso, nowIso, null]))}
    ON CONFLICT (id) DO UPDATE
       SET keys = sync_engine_known_mutations.keys || excluded.keys,
           updated_at = excluded.updated_at
     WHERE LENGTH(sync_engine_known_mutations.keys) + LENGTH(excluded.keys)
           <= ${MAX_KEYS_LENGTH}
    RETURNING sync_engine_known_mutations.id
  `);
  return new Set(written.map(({ id }) => id));
}

function groupBucketIds(groups: readonly KnownGroup[]): readonly string[] {
  const bucketIds: string[] = [];
  for (const group of groups) {
    for (let bucket = 0; bucket < MAX_KNOWN_BUCKETS_PER_MONTH; bucket += 1) {
      bucketIds.push(knownBucketRowId(group.month, group.clientId, bucket));
    }
  }
  return bucketIds;
}

async function packGroupIntoBuckets(args: {
  readonly tx: Reads;
  readonly group: KnownGroup;
  readonly lengths: ReadonlyMap<string, number>;
  readonly nowIso: string;
  readonly pinnedIds: Set<string>;
}): Promise<void> {
  const { tx, group, lengths, nowIso, pinnedIds } = args;
  let offset = 0;
  for (
    let bucket = 0;
    bucket < MAX_KNOWN_BUCKETS_PER_MONTH && offset < group.entries.length;
    bucket += 1
  ) {
    const bucketId = knownBucketRowId(group.month, group.clientId, bucket);
    const fit = Math.floor(
      Math.max(0, MAX_KEYS_LENGTH - (lengths.get(bucketId) ?? 0)) / KEY_LENGTH
    );
    if (fit <= 0) continue;
    const slice = group.entries.slice(offset, offset + fit);
    const keys = slice.map((entry) => entry.key).join('');
    const written = await upsertKnownRows(tx, [[bucketId, keys, nowIso]]);
    if (written.has(bucketId)) offset += slice.length;
  }
  for (const entry of group.entries.slice(offset)) {
    pinnedIds.add(entry.receiptId);
  }
}

async function fillOverflowGroups(
  tx: Reads,
  groups: readonly KnownGroup[],
  nowIso: string,
  pinnedIds: Set<string>
): Promise<void> {
  const bucketIds: readonly string[] = groupBucketIds(groups);
  const existing = await tx.query(sql<{ id: string; len: number | string }>`
    SELECT id, LENGTH(keys) AS len
      FROM sync_engine_known_mutations
     WHERE id IN (${join(bucketIds)})
  `);
  const lengths = new Map(existing.map((row) => [row.id, Number(row.len)]));
  for (const group of groups) {
    await packGroupIntoBuckets({ tx, group, lengths, nowIso, pinnedIds });
  }
}

async function rememberApplied(
  tx: Reads,
  receipts: readonly ForgottenReceipt[],
  nowMs: number,
  nowIso: string
): Promise<ReadonlySet<string>> {
  const oldestKept = monthsBefore(nowMs, MONTHS_KNOWN);
  const groups = new Map<string, KnownGroup>();
  for (const { id, client_id, status, created_at } of receipts) {
    if (status === 'rejected') continue;
    const createdMs = Date.parse(created_at);
    assert.ok(
      Number.isFinite(createdMs),
      'forgotten receipt created_at must be valid'
    );
    const month = monthOf(createdMs);
    if (month < oldestKept) continue;
    const baseId = knownBucketRowId(month, client_id, 0);
    const entry = { receiptId: id, key: keyOf(id) };
    const existing = groups.get(baseId);
    if (existing !== undefined) {
      existing.entries.push(entry);
    } else {
      groups.set(baseId, {
        month,
        clientId: client_id,
        baseId,
        entries: [entry],
      });
    }
  }
  if (groups.size === 0) return new Set();
  const fastGroups = [...groups.values()].filter(
    (group) => group.entries.length <= CHANGES_KNOWN_PER_MONTH
  );
  const writtenBaseIds = await upsertKnownRows(
    tx,
    fastGroups.map((group) => [
      group.baseId,
      group.entries.map((entry) => entry.key).join(''),
      nowIso,
    ])
  );
  const overflowing = [...groups.values()].filter(
    (group) => !writtenBaseIds.has(group.baseId)
  );
  const pinnedIds = new Set<string>();
  if (overflowing.length > 0) {
    await fillOverflowGroups(tx, overflowing, nowIso, pinnedIds);
  }
  return pinnedIds;
}

async function pinUnrememberedReceipts(
  tx: Writes,
  receipts: readonly ForgottenReceipt[],
  pinnedIds: ReadonlySet<string>,
  nowIso: string
): Promise<void> {
  if (pinnedIds.size === 0) return;
  const pinned = receipts.filter((receipt) => pinnedIds.has(receipt.id));
  if (pinned.length === 0) return;
  await tx.run(sql`
    INSERT INTO sync_engine_mutations_applied (
      id, mutation_id, client_id, queue_id, seq, status,
      created_at, updated_at, deleted_at
    )
    VALUES ${bulk(
      pinned.map((receipt) => [
        receipt.id,
        receipt.mutation_id,
        receipt.client_id,
        receipt.queue_id,
        receipt.seq,
        receipt.status,
        receipt.created_at,
        nowIso,
        receipt.deleted_at,
      ])
    )}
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
  const nowIso = new Date(nowMs).toISOString();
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
                sync_engine_mutations_applied.mutation_id,
                sync_engine_mutations_applied.client_id,
                sync_engine_mutations_applied.queue_id,
                sync_engine_mutations_applied.seq,
                sync_engine_mutations_applied.status,
                sync_engine_mutations_applied.created_at,
                sync_engine_mutations_applied.deleted_at
    `);
    const pinnedIds = await rememberApplied(tx, receipts, nowMs, nowIso);
    await pinUnrememberedReceipts(tx, receipts, pinnedIds, nowIso);
    await forgetRefusals(tx, receipts);
    return receipts.length - pinnedIds.size;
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
