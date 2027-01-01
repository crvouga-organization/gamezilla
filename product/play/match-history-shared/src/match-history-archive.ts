import sql from '@platform/sql-shared/sql';
import {
  type ChessHistoryCodecPort,
  decodeMatchHistoryPayload,
} from './match-history-codec';
import {
  loadRegisteredChessHistoryCodec,
  type MinimalSqlWriter,
} from './match-history-codec-registry';
import { formatMatchHistoryPgn } from './match-history-export';
import {
  hasMatchHistoryBinaryFlag,
  MATCH_HISTORY_META,
  type MatchHistoryOutcome,
  META_FLAGS,
} from './match-history-meta';
import { archiveCompletedOnlineMatch } from './match-history-writer';

export type ArchivableMultiplayerGame = {
  readonly id: string;
  readonly white_id: string;
  readonly black_id: string;
  readonly red_id?: string | null;
  readonly blue_id?: string | null;
  readonly rematch_of: string | null;
  readonly fen: string;
  readonly pgn: string;
  readonly revision: number;
  readonly outcome: MatchHistoryOutcome | 'ongoing';
  readonly winners?: string | null;
  readonly reason: string | null;
  readonly time_control: string | null;
  readonly stand_ins?: string | null;
  readonly white_rating: string | null;
  readonly black_rating: string | null;
  readonly white_rating_diff: number | null;
  readonly black_rating_diff: number | null;
  readonly turn_times?: string | null | undefined;
};

const LOADED_TURN_TIMES = new WeakMap<object, string | null>();

export function takeLoadedTurnTimes<
  T extends { readonly turn_times?: string | null | undefined },
>(row: T): Omit<T, 'turn_times'> {
  const { turn_times, ...rest } = row;
  if (turn_times !== undefined) LOADED_TURN_TIMES.set(rest, turn_times);
  return rest;
}

export function loadedTurnTimesFor(source: object): string | null | undefined {
  return LOADED_TURN_TIMES.get(source);
}

function combineTurnTimes(
  base: string | null | undefined,
  extra: string | undefined
): string | null {
  const combined = `${base ?? ''}${extra ?? ''}`;
  return combined.length > 0 ? combined : null;
}

export async function readTurnTimesForArchive(
  tx: MinimalSqlWriter,
  game: Pick<ArchivableMultiplayerGame, 'id' | 'time_control' | 'turn_times'>,
  options: {
    readonly turnTime: string | undefined;
    readonly isDaily: boolean;
    readonly knownTurnTimes?: string | null | undefined;
  }
): Promise<string | null> {
  if (game.turn_times !== undefined) return game.turn_times;
  if (options.knownTurnTimes !== undefined) {
    return combineTurnTimes(options.knownTurnTimes, options.turnTime);
  }
  if (game.time_control === null || options.isDaily) {
    return options.turnTime ?? null;
  }
  const rows = await tx.query(sql<{ readonly turn_times: string | null }>`
    SELECT turn_times FROM chess_multiplayer_games WHERE id = ${game.id}`);
  return combineTurnTimes(rows[0]?.turn_times, options.turnTime);
}

export function isUnstartedAbort(
  game: Pick<
    ArchivableMultiplayerGame,
    'outcome' | 'revision' | 'red_id' | 'blue_id'
  >
): boolean {
  if (game.outcome !== 'aborted') return false;
  const requiredMoves =
    2 + Number(Boolean(game.red_id)) + Number(Boolean(game.blue_id));
  return game.revision < requiredMoves;
}

export async function archiveMultiplayerGame(
  tx: MinimalSqlWriter,
  game: ArchivableMultiplayerGame,
  options: {
    readonly stakes: string;
    readonly clocks?: readonly (number | null)[] | undefined;
    readonly nowMs: number;
  }
): Promise<(() => string) | undefined> {
  if (game.outcome === 'ongoing' || isUnstartedAbort(game)) return;
  const { row, chessCodec } = await archiveCompletedOnlineMatch(tx, {
    id: game.id,
    whiteId: game.white_id,
    blackId: game.black_id,
    redId: game.red_id ?? null,
    blueId: game.blue_id ?? null,
    rematchOf: game.rematch_of,
    fen: game.fen,
    pgn: game.pgn,
    outcome: game.outcome,
    winners: game.winners ?? null,
    reason: game.reason,
    timeControl: game.time_control,
    stakes: options.stakes,
    standIns: game.stand_ins ?? null,
    whiteRating: game.white_rating,
    blackRating: game.black_rating,
    whiteRatingDiff: game.white_rating_diff,
    blackRatingDiff: game.black_rating_diff,
    ...(options.clocks === undefined
      ? {}
      : { remainingClocksMs: options.clocks }),
    endedAtIso: new Date(options.nowMs).toISOString(),
  });
  if (!hasMatchHistoryBinaryFlag(row.meta)) return () => game.pgn;
  return () =>
    decodeArchivedPgnFromRow(
      {
        meta: row.meta,
        payload: row.payload,
        white_id: row.whiteId,
        black_id: row.blackId,
      },
      chessCodec
    ) || game.pgn;
}

export async function readAndPrepareEnd(
  tx: MinimalSqlWriter,
  game: ArchivableMultiplayerGame,
  options: {
    readonly turnTime: string | undefined;
    readonly isDaily: boolean;
    readonly stakes: string;
    readonly nowMs: number;
    readonly knownTurnTimes?: string | null | undefined;
    readonly toClocks: (
      raw: string | null,
      revision: number
    ) => readonly (number | null)[] | undefined;
  }
): Promise<{
  readonly fullTurnTimes: string | null;
  readonly writesArchive: boolean;
  readonly archive: () => ReturnType<typeof archiveMultiplayerGame>;
}> {
  if (isUnstartedAbort(game)) {
    return {
      fullTurnTimes: null,
      writesArchive: false,
      archive: () => Promise.resolve(undefined),
    };
  }
  const fullTurnTimes = await readTurnTimesForArchive(tx, game, {
    turnTime: options.turnTime,
    isDaily: options.isDaily,
    knownTurnTimes: options.knownTurnTimes,
  });
  const clocks = options.toClocks(fullTurnTimes, game.revision);
  return {
    fullTurnTimes,
    writesArchive: true,
    archive: () =>
      archiveMultiplayerGame(tx, game, {
        stakes: options.stakes,
        clocks,
        nowMs: options.nowMs,
      }),
  };
}

type ArchivedPgnRow = {
  readonly meta: unknown;
  readonly payload: unknown;
  readonly white_id: unknown;
  readonly black_id: unknown;
};

export function decodeArchivedPgnFromRow(
  row: ArchivedPgnRow,
  codec?: ChessHistoryCodecPort
): string {
  const meta = MATCH_HISTORY_META.unpack(row.meta);
  if (meta === null) return '';
  const decoded = decodeMatchHistoryPayload(row, codec);
  if (decoded.kind === 'chess') {
    if (decoded.moves.length === 0) return '';
    const erased = META_FLAGS.erasedSeats(meta.flags);
    return formatMatchHistoryPgn({
      meta,
      whiteLabel: MATCH_HISTORY_META.seatLabel(
        typeof row.white_id === 'string' ? row.white_id : null,
        erased.includes('white')
      ),
      blackLabel: MATCH_HISTORY_META.seatLabel(
        typeof row.black_id === 'string' ? row.black_id : null,
        erased.includes('black')
      ),
      sanMoves: decoded.moves.map((move) => move.san),
      startFen: decoded.startFen,
    });
  }
  return decoded.kind === 'generic'
    ? (decoded.extras?.pg ?? decoded.moves[0] ?? '')
    : '';
}

function needsArchivedPgn(row: Readonly<Record<string, unknown>>): boolean {
  return (
    row['outcome'] !== 'ongoing' && row['pgn'] === '' && row['mh_p'] != null
  );
}

function stripArchiveColumns(
  row: Record<string, unknown>
): Record<string, unknown> {
  if (
    !('mh_m' in row) &&
    !('mh_p' in row) &&
    !('mh_w' in row) &&
    !('mh_b' in row)
  ) {
    return row;
  }
  const { mh_m: _m, mh_p: _p, mh_w: _w, mh_b: _b, ...clean } = row;
  return clean;
}

export async function hydrateArchivedGameRowsAsync(
  rows: readonly Record<string, unknown>[]
): Promise<Record<string, unknown>[]> {
  const needsBinaryCodec = rows.some(
    (row) => needsArchivedPgn(row) && hasMatchHistoryBinaryFlag(row['mh_m'])
  );
  const codec = needsBinaryCodec
    ? await loadRegisteredChessHistoryCodec()
    : undefined;
  return rows.map((row) => {
    const clean = stripArchiveColumns(row);
    if (!needsArchivedPgn(row)) return clean;
    const pgn = decodeArchivedPgnFromRow(
      {
        meta: row['mh_m'],
        payload: row['mh_p'],
        white_id: row['mh_w'],
        black_id: row['mh_b'],
      },
      codec
    );
    return pgn === '' ? clean : { ...clean, pgn };
  });
}

async function readArchivedPgn(
  tx: MinimalSqlWriter,
  gameId: string
): Promise<string> {
  const rows = await tx.query(
    sql<ArchivedPgnRow>`SELECT meta, payload, white_id, black_id FROM match_history WHERE id = ${gameId}`
  );
  const row = rows[0];
  if (row === undefined) return '';
  const codec = hasMatchHistoryBinaryFlag(row.meta)
    ? await loadRegisteredChessHistoryCodec()
    : undefined;
  return decodeArchivedPgnFromRow(row, codec);
}

export async function hydrateSettledGamePgn<
  T extends ArchivableMultiplayerGame,
>(tx: MinimalSqlWriter, game: T): Promise<T> {
  if (game.outcome === 'ongoing' || game.pgn !== '' || isUnstartedAbort(game))
    return game;
  const pgn = await readArchivedPgn(tx, game.id);
  return pgn === '' ? game : { ...game, pgn };
}
