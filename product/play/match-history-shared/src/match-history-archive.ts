import sql from '@platform/sql-shared/sql';
import type { MinimalSqlWriter } from './match-history-codec-registry';
import type { MatchHistoryOutcome } from './match-history-meta';
import {
  archiveCompletedOnlineMatch,
  readArchivedPgn,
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

export function archiveMultiplayerGame(
  tx: MinimalSqlWriter,
  game: ArchivableMultiplayerGame,
  options: {
    readonly stakes: string;
    readonly clocks?: readonly (number | null)[] | undefined;
    readonly nowMs: number;
  }
): Promise<void> {
  if (game.outcome === 'ongoing') return Promise.resolve();
  return archiveCompletedOnlineMatch(tx, {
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
  readonly archive: () => Promise<void>;
}> {
  const fullTurnTimes = await readTurnTimesForArchive(tx, game, {
    turnTime: options.turnTime,
    isDaily: options.isDaily,
    knownTurnTimes: options.knownTurnTimes,
  });
  const clocks = options.toClocks(fullTurnTimes, game.revision);
  return {
    fullTurnTimes,
    archive: () =>
      archiveMultiplayerGame(tx, game, {
        stakes: options.stakes,
        clocks,
        nowMs: options.nowMs,
      }),
  };
}

export async function hydrateSettledGamePgn<
  T extends ArchivableMultiplayerGame,
>(tx: MinimalSqlWriter, game: T): Promise<T> {
  if (game.outcome === 'ongoing' || game.pgn !== '') return game;
  const pgn = await readArchivedPgn(tx, game.id);
  return pgn === '' ? game : { ...game, pgn };
}
