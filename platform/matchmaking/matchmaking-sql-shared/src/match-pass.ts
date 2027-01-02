import type { AttributeState } from '@platform/attribute-shared/attribute';
import { asKeywordRecord } from '@platform/keyword-shared/keyword';
import { pairMatch } from '@platform/matchmaking-shared/compatibility';
import type { FormulaWire } from '@platform/matchmaking-shared/formula-wire';
import { planGroups } from '@platform/matchmaking-shared/groups';
import type { RadiusOptions } from '@platform/matchmaking-shared/types';
import type { SqlClient, SqlTx } from '@platform/sql-client-shared/interface';
import sql, { type Sql } from '@platform/sql-shared/sql';
import type { WaitingRow } from './matchmaker-internals';
import { epochMs, parseJsonObject } from './matchmaker-internals';
import {
  deleteWaitingIdsQuery,
  insertMatchedRowsQuery,
} from './matchmaker-queries';
import { hasPostgresRowLocking } from './owner-lock';
import { lockPartition } from './partition-lock';
import { activePartitionId } from './tables';
import { matchmakingTransaction, StaleMatchCandidates } from './transaction';
import { parseFormulaWires, parseMetadataRecord } from './wire-values';

export type FormedParticipant = {
  readonly id: string;
  readonly ownerId: string;
  readonly joinedAtMs: number;
  readonly data: AttributeState;
  readonly metadata: Record<string, unknown> | null;
  readonly formulas?: readonly FormulaWire[];
};

type WaitingSnapshot = FormedParticipant & {
  readonly formulas: readonly FormulaWire[];
};

export type MatchFormation = {
  readonly matchId: string;
  readonly participants: readonly FormedParticipant[];
};

export type FormationPorts = {
  readonly partitionSignature: string;
  readonly groupSize: number;
  readonly maxPairsPerPass: number;
  readonly radius: RadiusOptions;
  readonly nowMs: number;
  readonly createId: () => string;
  readonly matchIdFor?: (participants: readonly FormedParticipant[]) => string;
  readonly restrictionsFor?: (
    tx: SqlTx,
    owners: readonly string[]
  ) => Promise<readonly (readonly [string, string])[]>;
  readonly restrictionScan?: (
    tx: SqlTx
  ) => Promise<readonly (readonly [string, string])[]>;
  readonly restrictionScanQuery?: Sql<{
    readonly owner_a: string;
    readonly owner_b: string;
  }>;
  readonly prepare?: (tx: SqlTx, formation: MatchFormation) => Promise<void>;
  readonly onFormed?: (tx: SqlTx, formation: MatchFormation) => Promise<void>;
};

function toWaitingSnapshot(row: WaitingRow): WaitingSnapshot {
  return {
    id: row.id,
    ownerId: row.owner_id,
    joinedAtMs: epochMs(row.joined_at),
    data: asKeywordRecord(
      parseJsonObject(row.data, 'matchmaking waiting data'),
      'matchmaking waiting data'
    ),
    formulas: parseFormulaWires(row.formulas, 'matchmaking waiting formulas'),
    metadata: parseMetadataRecord(row.metadata),
  };
}

async function waitingRows(
  tx: SqlTx,
  args: FormationPorts
): Promise<WaitingRow[]> {
  return tx.query(sql<WaitingRow>`SELECT w.id, w.owner_id, w.joined_at, w.data, w.formulas, w.metadata
    FROM matchmaking_waiting AS w JOIN matchmaking_owners AS o ON o.id = w.owner_id
    WHERE w.partition_signature = ${args.partitionSignature} AND w.group_size = ${args.groupSize}
      AND w.deleted_at IS NULL AND o.available = ${true} AND o.current_id = w.id
    ORDER BY w.accepted_order ASC`);
}

function partitionRestrictionRows(tx: SqlTx, args: FormationPorts) {
  return tx.query(sql<{ owner_a: string; owner_b: string }>`
    SELECT r.owner_a, r.owner_b FROM matchmaking_restrictions AS r
    JOIN matchmaking_waiting AS a ON a.owner_id = r.owner_a AND a.deleted_at IS NULL
    JOIN matchmaking_waiting AS b ON b.owner_id = r.owner_b AND b.deleted_at IS NULL
    WHERE r.restricted = ${true} AND r.deleted_at IS NULL
      AND a.partition_signature = ${args.partitionSignature} AND a.group_size = ${args.groupSize}
      AND b.partition_signature = ${args.partitionSignature} AND b.group_size = ${args.groupSize}`);
}

function restrictionSet(
  rows: readonly { readonly owner_a: string; readonly owner_b: string }[],
  facts: readonly (readonly [string, string])[]
): Set<string> {
  return new Set(
    [...rows.map((row) => [row.owner_a, row.owner_b] as const), ...facts].map(
      (pair) => JSON.stringify([...pair].sort())
    )
  );
}

async function commitGroup(
  tx: SqlTx,
  args: FormationPorts,
  group: readonly WaitingSnapshot[]
): Promise<void> {
  const nowIso = new Date(args.nowMs).toISOString();
  const matchId = args.matchIdFor?.(group) ?? args.createId();
  const formation: MatchFormation = { matchId, participants: group };
  const deleting = tx.query(
    deleteWaitingIdsQuery({
      ids: group.map((person) => person.id),
      nowIso,
      nowMs: args.nowMs,
    })
  );
  const preparing = args.prepare?.(tx, formation) ?? Promise.resolve();
  await Promise.allSettled([deleting, preparing]);
  const claimed = await deleting;
  if (claimed.length !== group.length)
    throw new StaleMatchCandidates('Search ended during match formation');
  await preparing;
  const inserting = tx.run(
    insertMatchedRowsQuery(
      group.map((member) => ({
        id: member.id,
        ownerId: member.ownerId,
        matchId,
        joinedAt: member.joinedAtMs,
        matchedAt: args.nowMs,
        dataJson: JSON.stringify(member.data),
        metadataJson:
          member.metadata === null ? null : JSON.stringify(member.metadata),
        nowIso,
      }))
    )
  );
  const formed = args.onFormed?.(tx, formation) ?? Promise.resolve();
  await Promise.allSettled([inserting, formed]);
  await Promise.all([inserting, formed]);
}

function parseJsonArray<T>(raw: unknown): T[] {
  if (raw === null || raw === undefined) return [];
  const parsed: unknown = typeof raw === 'string' ? JSON.parse(raw) : raw;
  return Array.isArray(parsed) ? (parsed as T[]) : [];
}

async function loadPassWithLock(tx: SqlTx, args: FormationPorts) {
  if (hasPostgresRowLocking(tx) && args.restrictionScanQuery !== undefined) {
    const partitionId = activePartitionId(
      args.partitionSignature,
      args.groupSize
    );
    const [combined] = await tx.query(sql<{
      readonly partition_found: number | string;
      readonly waiting: unknown;
      readonly restrictions: unknown;
      readonly scanned: unknown;
    }>`
      WITH locked_partition AS MATERIALIZED (
        SELECT id FROM matchmaking_active_partitions
        WHERE id = ${partitionId} FOR UPDATE
      ), waiting AS MATERIALIZED (
        SELECT w.id, w.owner_id, w.joined_at, w.data, w.formulas, w.metadata
        FROM matchmaking_waiting AS w JOIN matchmaking_owners AS o ON o.id = w.owner_id
        WHERE w.partition_signature = ${args.partitionSignature} AND w.group_size = ${args.groupSize}
          AND w.deleted_at IS NULL AND o.available = ${true} AND o.current_id = w.id
        ORDER BY w.accepted_order ASC
      ), restrictions AS MATERIALIZED (
        SELECT r.owner_a, r.owner_b FROM matchmaking_restrictions AS r
        JOIN matchmaking_waiting AS a ON a.owner_id = r.owner_a AND a.deleted_at IS NULL
        JOIN matchmaking_waiting AS b ON b.owner_id = r.owner_b AND b.deleted_at IS NULL
        WHERE r.restricted = ${true} AND r.deleted_at IS NULL
          AND a.partition_signature = ${args.partitionSignature} AND a.group_size = ${args.groupSize}
          AND b.partition_signature = ${args.partitionSignature} AND b.group_size = ${args.groupSize}
      ), scanned AS MATERIALIZED (${args.restrictionScanQuery})
      SELECT
        (SELECT count(*) FROM locked_partition) AS partition_found,
        (SELECT json_agg(_w) FROM waiting AS _w) AS waiting,
        (SELECT json_agg(_r) FROM restrictions AS _r) AS restrictions,
        (SELECT json_agg(_s) FROM scanned AS _s) AS scanned`);
    if (combined !== undefined && Number(combined.partition_found) > 0) {
      const scannedRows = parseJsonArray<{
        readonly owner_a: string;
        readonly owner_b: string;
      }>(combined.scanned);
      return {
        candidates: parseJsonArray<WaitingRow>(combined.waiting),
        rows: parseJsonArray<{ owner_a: string; owner_b: string }>(
          combined.restrictions
        ),
        scanned: scannedRows.map(
          (row) => [row.owner_a, row.owner_b] as readonly [string, string]
        ),
      };
    }
  }
  const locked = lockPartition(tx, {
    signature: args.partitionSignature,
    groupSize: args.groupSize,
    nowMs: args.nowMs,
  });
  const candidatesPromise = waitingRows(tx, args);
  const restrictionsPromise = partitionRestrictionRows(tx, args);
  const scanPromise = args.restrictionScan?.(tx);
  const [candidates, , rows, scanned] = await Promise.all([
    candidatesPromise,
    locked,
    restrictionsPromise,
    scanPromise ?? Promise.resolve(undefined),
  ]);
  return { candidates, rows, scanned };
}

export async function formMatches(
  tx: SqlTx,
  args: FormationPorts
): Promise<number> {
  const { candidates, rows, scanned } = await loadPassWithLock(tx, args);
  if (candidates.length < args.groupSize) return 0;
  const snapshot = candidates.map(toWaitingSnapshot);
  const facts =
    scanned ??
    (await (args.restrictionsFor?.(
      tx,
      snapshot.map((row) => row.ownerId)
    ) ?? Promise.resolve([])));
  const restricted = restrictionSet(rows, facts);
  const groups = planGroups({
    candidates: snapshot,
    groupSize: args.groupSize,
    maxGroups: args.maxPairsPerPass,
    acceptsPair: (a, b) =>
      a.ownerId !== b.ownerId &&
      !restricted.has(JSON.stringify([a.ownerId, b.ownerId].sort())) &&
      pairMatch({ a, b, nowMs: args.nowMs, globalRadius: args.radius }),
  });
  for (const group of groups) await commitGroup(tx, args, group);
  return groups.length;
}

export async function runFormation(
  args: FormationPorts & { readonly sqlClient: SqlClient }
): Promise<number> {
  return matchmakingTransaction(args.sqlClient, (tx) => formMatches(tx, args));
}
