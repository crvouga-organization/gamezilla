import sql from '@platform/sql-shared/sql';
import { rememberRead } from '@platform/sync-engine-shared/define-mutation';
import type {
  MutationDb,
  MutationEnv,
} from '@platform/sync-engine-shared/mutations-types';
import { recordDailyResult } from '@product/game-puzzle-daily-shared/record-daily-result';
import { PUZZLE_INTERACTION_KIND } from './interaction-entities';
import { puzzleNamespaceOf } from './puzzle-namespace';
import { solveStars } from './puzzle-stars';
import { puzzleAttemptedEvent } from './telemetry';

export type RecordedMoveRow = {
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

export function recordAbsorbedPuzzleStart(
  ctx: { readonly tx: MutationDb; readonly env: MutationEnv },
  entry: {
    readonly ownerId: string;
    readonly puzzleId: string;
    readonly solveIdx: number;
    readonly startedAt?: string | undefined;
  }
): Promise<void> {
  if (entry.startedAt === undefined) return Promise.resolve();
  return puzzleAttemptedEvent.record(ctx, {
    id: `${entry.ownerId}:${entry.puzzleId}:${entry.solveIdx}:${PUZZLE_INTERACTION_KIND.started}`,
    attributes: {
      'puzzle.id': entry.puzzleId,
      'subject.id': ctx.env.actorId,
    },
  });
}

export async function recordRatedDailyTry(
  ctx: { readonly tx: MutationDb; readonly env: MutationEnv },
  attempt: {
    readonly ownerId: string;
    readonly puzzleId: string;
    readonly outcome: 'solved' | 'failed' | 'abandoned';
  },
  play: RecordedPlay,
  solves: (moves: readonly string[]) => boolean
): Promise<void> {
  const { ownerId, puzzleId, outcome } = attempt;
  if (outcome === PUZZLE_INTERACTION_KIND.abandoned) return;
  const solved = outcome === PUZZLE_INTERACTION_KIND.solved;
  if (solved && !solves(play.moves)) return;
  const namespace = puzzleNamespaceOf(puzzleId);
  const game = ctx.env.turnGames?.games.find(
    (entry) => entry.capabilities.puzzles?.namespace === namespace
  );
  if (game === undefined) return;
  await recordDailyResult(ctx, game.capabilities.puzzles?.daily, {
    ownerId,
    gameId: game.rules.id,
    puzzleId,
    solved,
    moves: null,
    durationMs: null,
    hints: play.hints,
    stars: solved ? solveStars(play.hints) : null,
    startedAt: play.startedAt,
  });
}
