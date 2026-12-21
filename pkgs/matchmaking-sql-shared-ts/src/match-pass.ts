import type { AttributeState } from '@pkgs/attribute-shared-ts/attribute';
import { asKeywordRecord } from '@pkgs/keyword-shared-ts/keyword';
import { pairMatch } from '@pkgs/matchmaking-root-shared-ts/compatibility';
import type { FormulaWire } from '@pkgs/matchmaking-root-shared-ts/formula-wire';
import { planGroups } from '@pkgs/matchmaking-root-shared-ts/groups';
import type { RadiusOptions } from '@pkgs/matchmaking-root-shared-ts/types';
import type {
  SqlClient,
  SqlTx,
} from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';
import type { WaitingRow } from './matchmaker-internals';
import { epochMs, parseJsonObject } from './matchmaker-internals';
import {
  deleteWaitingIdsQuery,
  insertMatchedRowsQuery,
} from './matchmaker-queries';
import { lockPartition } from './partition-lock';
import { matchmakingTransaction, StaleMatchCandidates } from './transaction';
import { parseFormulaWires, parseMetadataRecord } from './wire-values';

export type FormedParticipant = {
  readonly id: string;
  readonly ownerId: string;
  readonly joinedAtMs: number;
  readonly data: AttributeState;
  readonly metadata: Record<string, unknown> | null;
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

function waitingRows(tx: SqlTx, args: FormationPorts): Promise<WaitingRow[]> {
  return new Promise<WaitingRow[]>((resolve) => {
    resolve(
      tx.query(sql<WaitingRow>`SELECT w.id, w.owner_id, w.joined_at, w.data, w.formulas, w.metadata
    FROM matchmaking_waiting AS w JOIN matchmaking_owners AS o ON o.id = w.owner_id
    WHERE w.partition_signature = ${args.partitionSignature} AND w.group_size = ${args.groupSize}
      AND w.deleted_at IS NULL AND o.available = ${true} AND o.current_id = w.id
    ORDER BY w.accepted_order ASC`)
    );
  });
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

export async function formMatches(
  tx: SqlTx,
  args: FormationPorts
): Promise<number> {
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

export function runFormation(
  args: FormationPorts & { readonly sqlClient: SqlClient }
): Promise<number> {
  return matchmakingTransaction(args.sqlClient, (tx) => formMatches(tx, args));
}
