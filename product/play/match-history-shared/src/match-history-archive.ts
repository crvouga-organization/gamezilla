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
import { formatOnlineWireRow } from './match-history-wire';
import {
  archiveCompletedOnlineMatch,
  insertMatchHistoryRows,
  type MatchHistoryRowWrite,
  prepareOnlineMatchHistoryRow,
} from './match-history-writer';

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

export type ArchivedRowCompaction = {
  readonly fen: boolean;
  readonly reason: boolean;
  readonly ratings: boolean;
};

const NO_ARCHIVED_COMPACTION: ArchivedRowCompaction = {
  fen: false,
  reason: false,
  ratings: false,
};

function toOnlineArchiveInput(
  game: ArchivableMultiplayerGame & { readonly outcome: MatchHistoryOutcome },
  options: {
    readonly stakes: string;
    readonly clocks?: readonly (number | null)[] | undefined;
    readonly nowMs: number;
  }
) {
  return {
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
  };
}

function pgnGetterForArchivedRow(
  game: ArchivableMultiplayerGame,
  row: MatchHistoryRowWrite,
  chessCodec: ChessHistoryCodecPort | undefined
): () => string {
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

export function settledRowCompaction(
  game: ArchivableMultiplayerGame,
  row: MatchHistoryRowWrite,
  chessCodec?: ChessHistoryCodecPort
): ArchivedRowCompaction {
  const decoded = decodeArchivedSettledFields(
    {
      meta: row.meta,
      ratings: row.ratings,
      payload: row.payload,
      white_id: row.whiteId,
      black_id: row.blackId,
    },
    chessCodec
  );
  if (decoded === null) return NO_ARCHIVED_COMPACTION;
  const twoSeat = !game.red_id && !game.blue_id;
  return {
    fen: decoded.fen.length > 0 && decoded.fen === game.fen,
    reason: decoded.reason !== null && decoded.reason === game.reason,
    ratings:
      twoSeat &&
      decoded.white_rating === game.white_rating &&
      decoded.black_rating === game.black_rating &&
      decoded.white_rating_diff === game.white_rating_diff &&
      decoded.black_rating_diff === game.black_rating_diff,
  };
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
  const { row, chessCodec } = await archiveCompletedOnlineMatch(
    tx,
    toOnlineArchiveInput({ ...game, outcome: game.outcome }, options)
  );
  return pgnGetterForArchivedRow(game, row, chessCodec);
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
  readonly compaction: ArchivedRowCompaction;
  readonly archive: () => ReturnType<typeof archiveMultiplayerGame>;
}> {
  if (game.outcome === 'ongoing' || isUnstartedAbort(game)) {
    return {
      fullTurnTimes: null,
      writesArchive: false,
      compaction: NO_ARCHIVED_COMPACTION,
      archive: () => Promise.resolve(undefined),
    };
  }
  const fullTurnTimes = await readTurnTimesForArchive(tx, game, {
    turnTime: options.turnTime,
    isDaily: options.isDaily,
    knownTurnTimes: options.knownTurnTimes,
  });
  const clocks = options.toClocks(fullTurnTimes, game.revision);
  const input = toOnlineArchiveInput(
    { ...game, outcome: game.outcome },
    { stakes: options.stakes, clocks, nowMs: options.nowMs }
  );
  const { row, chessCodec } = await prepareOnlineMatchHistoryRow(input);
  const compaction = settledRowCompaction(game, row, chessCodec);
  return {
    fullTurnTimes,
    writesArchive: true,
    compaction,
    archive: async () => {
      await insertMatchHistoryRows(tx, [row], input.endedAtIso);
      return pgnGetterForArchivedRow(game, row, chessCodec);
    },
  };
}

type ArchivedPgnRow = {
  readonly meta: unknown;
  readonly ratings?: unknown;
  readonly payload: unknown;
  readonly white_id: unknown;
  readonly black_id: unknown;
};

export type ArchivedSettledFields = {
  readonly pgn: string;
  readonly fen: string;
  readonly reason: string | null;
  readonly white_rating: string | null;
  readonly black_rating: string | null;
  readonly white_rating_diff: number | null;
  readonly black_rating_diff: number | null;
};

function decodeArchivedSettledFields(
  row: ArchivedPgnRow,
  codec?: ChessHistoryCodecPort
): ArchivedSettledFields | null {
  if (MATCH_HISTORY_META.unpack(row.meta) === null) return null;
  const wire = formatOnlineWireRow(row, codec);
  const reason = typeof wire['reason'] === 'string' ? wire['reason'] : '';
  return {
    pgn: typeof wire['pgn'] === 'string' ? wire['pgn'] : '',
    fen: typeof wire['fen'] === 'string' ? wire['fen'] : '',
    reason: reason.length > 0 ? reason : null,
    white_rating:
      typeof wire['white_rating'] === 'string' ? wire['white_rating'] : null,
    black_rating:
      typeof wire['black_rating'] === 'string' ? wire['black_rating'] : null,
    white_rating_diff:
      typeof wire['white_rating_diff'] === 'number'
        ? wire['white_rating_diff']
        : null,
    black_rating_diff:
      typeof wire['black_rating_diff'] === 'number'
        ? wire['black_rating_diff']
        : null,
  };
}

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

function needsArchivedHydration(
  row: Readonly<Record<string, unknown>>
): boolean {
  return (
    row['outcome'] !== 'ongoing' &&
    (row['pgn'] === '' || row['fen'] === '') &&
    row['mh_p'] != null
  );
}

function stripArchiveColumns(
  row: Record<string, unknown>
): Record<string, unknown> {
  if (
    !('mh_m' in row) &&
    !('mh_r' in row) &&
    !('mh_p' in row) &&
    !('mh_w' in row) &&
    !('mh_b' in row)
  ) {
    return row;
  }
  const { mh_m: _m, mh_r: _r, mh_p: _p, mh_w: _w, mh_b: _b, ...clean } = row;
  return clean;
}

function applyArchivedRatingsToRecord(
  clean: Record<string, unknown>,
  fields: ArchivedSettledFields
): Record<string, unknown> {
  return {
    ...(clean['white_rating'] == null && fields.white_rating !== null
      ? { white_rating: fields.white_rating }
      : {}),
    ...(clean['black_rating'] == null && fields.black_rating !== null
      ? { black_rating: fields.black_rating }
      : {}),
    ...(clean['white_rating_diff'] == null && fields.white_rating_diff !== null
      ? { white_rating_diff: fields.white_rating_diff }
      : {}),
    ...(clean['black_rating_diff'] == null && fields.black_rating_diff !== null
      ? { black_rating_diff: fields.black_rating_diff }
      : {}),
  };
}

function applyArchivedFieldsToRecord(
  clean: Record<string, unknown>,
  fields: ArchivedSettledFields
): Record<string, unknown> {
  const needsReason = clean['reason'] == null || clean['reason'] === '';
  return {
    ...clean,
    ...(clean['pgn'] === '' && fields.pgn !== '' ? { pgn: fields.pgn } : {}),
    ...(clean['fen'] === '' && fields.fen !== '' ? { fen: fields.fen } : {}),
    ...(needsReason ? { reason: fields.reason ?? clean['reason'] } : {}),
    ...applyArchivedRatingsToRecord(clean, fields),
  };
}

export async function hydrateArchivedGameRowsAsync(
  rows: readonly Record<string, unknown>[]
): Promise<Record<string, unknown>[]> {
  const needsBinaryCodec = rows.some(
    (row) =>
      needsArchivedHydration(row) && hasMatchHistoryBinaryFlag(row['mh_m'])
  );
  const codec = needsBinaryCodec
    ? await loadRegisteredChessHistoryCodec()
    : undefined;
  return rows.map((row) => {
    const clean = stripArchiveColumns(row);
    if (!needsArchivedHydration(row)) return clean;
    const fields = decodeArchivedSettledFields(
      {
        meta: row['mh_m'],
        ratings: row['mh_r'],
        payload: row['mh_p'],
        white_id: row['mh_w'],
        black_id: row['mh_b'],
      },
      codec
    );
    return fields === null ? clean : applyArchivedFieldsToRecord(clean, fields);
  });
}

async function readArchivedSettledFields(
  tx: MinimalSqlWriter,
  gameId: string
): Promise<ArchivedSettledFields | null> {
  const rows = await tx.query(
    sql<ArchivedPgnRow>`SELECT meta, ratings, payload, white_id, black_id FROM match_history WHERE id = ${gameId}`
  );
  const row = rows[0];
  if (row === undefined) return null;
  const codec = hasMatchHistoryBinaryFlag(row.meta)
    ? await loadRegisteredChessHistoryCodec()
    : undefined;
  return decodeArchivedSettledFields(row, codec);
}

function mergeSettledFields<T extends ArchivableMultiplayerGame>(
  game: T,
  fields: ArchivedSettledFields
): T {
  return {
    ...game,
    pgn: game.pgn || fields.pgn,
    fen: game.fen || fields.fen,
    reason: game.reason || (fields.reason ?? game.reason),
    white_rating: game.white_rating ?? fields.white_rating,
    black_rating: game.black_rating ?? fields.black_rating,
    white_rating_diff: game.white_rating_diff ?? fields.white_rating_diff,
    black_rating_diff: game.black_rating_diff ?? fields.black_rating_diff,
  };
}

export async function hydrateSettledGamePgn<
  T extends ArchivableMultiplayerGame,
>(tx: MinimalSqlWriter, game: T): Promise<T> {
  if (
    game.outcome === 'ongoing' ||
    (game.pgn !== '' && game.fen !== '') ||
    isUnstartedAbort(game)
  )
    return game;
  const fields = await readArchivedSettledFields(tx, game.id);
  return fields === null ? game : mergeSettledFields(game, fields);
}
