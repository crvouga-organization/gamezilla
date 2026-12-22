import sql from '@pkgs/sql-root-shared-ts/sql';
import { rememberRead } from '@pkgs/sync-engine-shared-ts/define-mutation';
import type { MutationDb } from '@pkgs/sync-engine-shared-ts/mutations-types';
import { PUZZLE_INTERACTION_KIND } from './interaction-entities';

type RecordedMoveRow = {
  readonly kind: string | null;
  readonly uci: string | null;
  readonly at: string | null;
};

export type RecordedPlay = {
  readonly moves: readonly string[];
  readonly hints: number;
  readonly startedAt: string | null;
};

function isMoveRows(value: unknown): value is RecordedMoveRow[] {
  return Array.isArray(value);
}

export function readRecordedMoveRows(
  tx: MutationDb,
  ownerId: string,
  puzzleId: string
): Promise<RecordedMoveRow[]> {
  return rememberRead(
    tx,
    `rate-puzzle:moves:${ownerId}:${puzzleId}`,
    () =>
      tx.query(sql<RecordedMoveRow>`
        SELECT kind, uci, "at"
        FROM chess_puzzle_interactions
        WHERE owner_id = ${ownerId}
          AND puzzle_id = ${puzzleId}
          AND deleted_at IS NULL
        ORDER BY activity_order ASC NULLS LAST, id ASC
      `),
    isMoveRows
  );
}

export async function recordedPlay(
  tx: MutationDb,
  ownerId: string,
  puzzleId: string
): Promise<RecordedPlay> {
  const rows = await readRecordedMoveRows(tx, ownerId, puzzleId);
  let playStart = -1;
  for (let index = 0; index < rows.length; index += 1) {
    if (rows[index]?.kind === PUZZLE_INTERACTION_KIND.started)
      playStart = index;
  }
  const play = playStart < 0 ? rows : rows.slice(playStart + 1);
  const moves: string[] = [];
  let hints = 0;
  for (const row of play) {
    if (row.kind === PUZZLE_INTERACTION_KIND.usedHint) hints += 1;
    if (row.kind !== PUZZLE_INTERACTION_KIND.moved) continue;
    if (row.uci === null || row.uci.length === 0) continue;
    moves.push(row.uci);
  }
  return { moves, hints, startedAt: rows[playStart]?.at ?? null };
}
