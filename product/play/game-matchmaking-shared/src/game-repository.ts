import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import {
  changeAvailabilities,
  lockOwners,
} from '@platform/matchmaking-sql-shared/owner-repository';
import { emitTamperRefusal } from '@platform/room-shared/types';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql, { idents, join } from '@platform/sql-shared/sql';
import {
  hasCapturedImage,
  patchCapturedImage,
} from '@platform/sync-engine-shared/captured-image';
import { rememberRead } from '@platform/sync-engine-shared/define-mutation';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import { positionEdition } from '@platform/turn-game-shared/game-capabilities';
import {
  hydrateSettledGamePgn,
  loadedTurnTimesFor,
  readAndPrepareEnd,
  takeLoadedTurnTimes,
} from '@product/match-history-shared/match-history-archive';
import { sqlWindowStartIso } from '@product/permissions-shared/ledger-time';
import { begunGamesSql } from '@product/permissions-shared/matched-game-allowance';
import { commandReceiptId } from './durable-names';
import { coloursQuery } from './game-colours';
import type { MultiplayerGame } from './game-state';
import { MULTIPLAYER_GAME_COLUMNS } from './game-state';
import { stakesOf } from './match-choice';
import { computerPlays, standInSides, stayedPeople } from './match-turn-limit';
import { decodeTurnTimes, stopMultiplayerClock } from './multiplayer-clock';
import { scheduleMultiplayerDeadline } from './multiplayer-deadline';
import { scheduleMultiplayerNotices } from './multiplayer-notices';
import { multiplayerOwner, multiplayerPeople } from './multiplayer-roster';
import { publishMatchGame } from './publish-match-game';
import { rateFinishedGame, recordThinkingTimes } from './rate-finished-game';
import { RATING_DIFF_KEYS, SETTLED_IMMUTABLE_KEYS } from './settled-fields';
import { recordGameTransition } from './telemetry';
import { isDailyTimeControl } from './time-control';

const COLUMNS = idents(MULTIPLAYER_GAME_COLUMNS);

function ownedGameWhere(gameId: string, ownerId: string) {
  return sql`id = ${gameId} AND (white_id = ${ownerId} OR black_id = ${ownerId} OR red_id = ${ownerId} OR blue_id = ${ownerId}) AND deleted_at IS NULL`;
}

function requireOwnedGame<T>(game: T | null | undefined): T {
  if (game == null)
    throw new MutationError(
      'CHESS_GAME_UNAVAILABLE',
      'No multiplayer game is available to you.'
    );
  return game;
}

export type MultiplayerOwnerFacts = {
  readonly unfinished: number;
  readonly colourBalance: number;
};

type SeatedGame = Pick<
  MultiplayerGame,
  'white_id' | 'black_id' | 'red_id' | 'blue_id' | 'stand_ins'
>;

type MultiplayerCommandReceipt = {
  readonly game_id: string;
  readonly kind: string;
};

function isReceipt(v: unknown): v is MultiplayerCommandReceipt | undefined {
  return (
    v === undefined ||
    (typeof v === 'object' && v !== null && 'game_id' in v && 'kind' in v)
  );
}

export function readMultiplayerCommandReceipt(
  tx: SqlTx,
  ownerId: string,
  requestId: string
): Promise<MultiplayerCommandReceipt | undefined> {
  return rememberRead(
    tx,
    `multiplayer-command-receipt:${ownerId}:${requestId}`,
    async () =>
      (
        await tx.query(sql<MultiplayerCommandReceipt>`
      SELECT game_id, kind FROM chess_multiplayer_commands WHERE owner_id = ${ownerId} AND request_id = ${requestId}`)
      )[0],
    isReceipt
  );
}

function justEnded(before: MultiplayerGame, after: MultiplayerGame) {
  return before.outcome === 'ongoing' && after.outcome !== 'ongoing';
}

function unsavedTurnTimes(before: MultiplayerGame, after: MultiplayerGame) {
  const unsaved = (after.turn_times ?? '')
    .split(';')
    .filter((entry) => Number.parseInt(entry, 10) > before.revision);
  return unsaved.length === 0 ? undefined : `${unsaved.join(';')};`;
}

function publishedStates(
  game: MultiplayerGame,
  ended: boolean,
  announce: MultiplayerGame | undefined
): readonly MultiplayerGame[] {
  if (announce === undefined) return [game];
  return ended ? [announce, game] : [announce];
}

const SETTLED_CORE_FIELDS = [...SETTLED_IMMUTABLE_KEYS, ...RATING_DIFF_KEYS];
function settledCoreDiffers(
  before: MultiplayerGame,
  after: MultiplayerGame
): boolean {
  return (
    stakesOf(before) !== stakesOf(after) ||
    SETTLED_CORE_FIELDS.some(
      (field) => (before[field] ?? null) !== (after[field] ?? null)
    )
  );
}

function assertMutableOrSettledAgreement(
  before: MultiplayerGame,
  after: MultiplayerGame
): void {
  if (before.outcome === 'ongoing' || !settledCoreDiffers(before, after))
    return;
  emitTamperRefusal({
    code: 'settled_match_mutation_blocked',
    layer: 'matchmaking',
    reason: 'blocked mutation of settled multiplayer game state',
  });
  throw new MutationError(
    'CHESS_GAME_OVER',
    'A settled multiplayer game cannot be altered.'
  );
}

const orNull = <T>(v: T | null | undefined): T | null => v ?? null;

type UpdateRowOptions = {
  readonly turnTime?: string;
  readonly archived?: boolean;
  readonly clearPgn?: boolean;
};

function updateGameRow(
  game: MultiplayerGame,
  before: MultiplayerGame,
  nowMs: number,
  options?: UpdateRowOptions
) {
  const archived = options?.archived === true;
  const pgn = options?.clearPgn ? '' : game.pgn;
  return sql`UPDATE chess_multiplayer_games SET fen = ${game.fen}, pgn = ${pgn},
      turn_times = CASE WHEN ${archived} THEN NULL WHEN ${options?.turnTime !== undefined} THEN COALESCE(turn_times, '') || ${options?.turnTime ?? null} ELSE turn_times END,
      revision = ${game.revision}, turn = ${game.turn}, outcome = ${game.outcome}, winners = ${orNull(game.winners)}, reason = ${game.reason},
      white_ms = ${game.white_ms}, black_ms = ${game.black_ms}, clock_at_ms = ${game.clock_at_ms}, paused_at_ms = ${game.paused_at_ms},
      draw_offer_by = ${game.draw_offer_by}, rematch_offer_by = ${game.rematch_offer_by},
      white_rating_diff = ${game.white_rating_diff}, black_rating_diff = ${game.black_rating_diff},
      red_ms = ${orNull(game.red_ms)}, blue_ms = ${orNull(game.blue_ms)}, red_rating_diff = ${orNull(game.red_rating_diff)}, blue_rating_diff = ${orNull(game.blue_rating_diff)},
      draw_votes = ${orNull(game.draw_votes)}, rematch_votes = ${orNull(game.rematch_votes)},
      turn_due_ms = ${orNull(game.turn_due_ms)}, turn_due_revision = ${orNull(game.turn_due_revision)}, stand_ins = ${orNull(game.stand_ins)}, seat_changes = ${orNull(game.seat_changes)},
      setup_ready = ${game.setup_ready}, updated_at = ${new Date(nowMs).toISOString()}
      WHERE id = ${game.id} AND outcome = 'ongoing' AND revision = ${before.revision} AND fen = ${before.fen} AND pgn = ${before.pgn} AND deleted_at IS NULL`;
}

function updateSettledGameAgreements(
  game: MultiplayerGame,
  expectedRevision: number,
  nowMs: number
) {
  return sql`UPDATE chess_multiplayer_games SET revision = ${game.revision},
      draw_offer_by = ${game.draw_offer_by}, rematch_offer_by = ${game.rematch_offer_by},
      draw_votes = ${game.draw_votes ?? null}, rematch_votes = ${game.rematch_votes ?? null},
      updated_at = ${new Date(nowMs).toISOString()}
      WHERE id = ${game.id} AND outcome <> 'ongoing' AND revision = ${expectedRevision} AND deleted_at IS NULL`;
}

type SaveGameWrite = {
  readonly server: boolean;
  readonly decidedInRoom?: boolean;
  readonly turnTime?: string | undefined;
  readonly announce?: MultiplayerGame;
  readonly publish?: {
    readonly createId: () => string;
    readonly serverNow?: () => Date;
    readonly synthetic?: boolean;
  };
};

function pinGameFacts(
  before: MultiplayerGame,
  after: MultiplayerGame
): MultiplayerGame {
  if (
    before.id !== after.id ||
    before.revision > after.revision ||
    positionEdition(before.fen) !== positionEdition(after.fen)
  )
    throw new MutationError(
      'CHESS_GAME_CONFLICT',
      'The match identity changed.'
    );
  return {
    ...after,
    stakes: before.stakes ?? null,
    time_control: before.time_control,
  };
}

export class MultiplayerGameRepository {
  constructor(private readonly tx: SqlTx) {}

  async unfinishedCount(ownerId: string): Promise<number> {
    const rows = await this.tx.query(sql<SeatedGame>`
      SELECT white_id, black_id, red_id, blue_id, stand_ins FROM chess_multiplayer_games
      WHERE (white_id = ${ownerId} OR black_id = ${ownerId} OR red_id = ${ownerId} OR blue_id = ${ownerId}) AND outcome = 'ongoing' AND deleted_at IS NULL`);
    return rows.filter((row) => !computerPlays(row, ownerId)).length;
  }

  async searchLimits(ownerId: string, sinceMs: number) {
    const rows = await this.tx.query(sql<
      SeatedGame & { readonly created_at: unknown; readonly outcome: string }
    >`
      SELECT created_at, outcome, white_id, black_id, red_id, blue_id, stand_ins FROM chess_multiplayer_games
      WHERE (white_id = ${ownerId} OR black_id = ${ownerId} OR red_id = ${ownerId} OR blue_id = ${ownerId})
        AND outcome <> 'aborted' AND deleted_at IS NULL
        AND (outcome = 'ongoing' OR created_at >= ${sqlWindowStartIso(sinceMs)})`);
    return {
      unfinished: rows.filter(
        (row) => row.outcome === 'ongoing' && !computerPlays(row, ownerId)
      ).length,
      startedAt: rows.map((row) => row.created_at),
    };
  }

  // The guard and prepare share counts only. Activation still loads live games
  // and a reconciliation can require a fresh count in the same transaction.
  preparedSearchLimits(ownerId: string, sinceMs: number) {
    type Limits = Awaited<
      ReturnType<MultiplayerGameRepository['searchLimits']>
    >;
    return rememberRead(
      this.tx,
      `prepared-search-limits:${JSON.stringify([ownerId, sinceMs])}`,
      () => this.searchLimits(ownerId, sinceMs),
      (value): value is Limits =>
        typeof value === 'object' &&
        value !== null &&
        'unfinished' in value &&
        typeof value.unfinished === 'number' &&
        'startedAt' in value &&
        Array.isArray(value.startedAt)
    );
  }

  async begunAt(ownerId: string, sinceMs: number): Promise<readonly unknown[]> {
    const rows = await this.tx.query(
      begunGamesSql(ownerId, sqlWindowStartIso(sinceMs))
    );
    return rows.map((row) => row.created_at);
  }

  async matchmakingFacts(
    ownerIds: readonly string[]
  ): Promise<ReadonlyMap<string, MultiplayerOwnerFacts>> {
    const facts = new Map(
      ownerIds.map((id) => [id, { unfinished: 0, colourBalance: 0 }])
    );
    if (facts.size === 0) return facts;
    const owners: readonly string[] = [...facts.keys()];
    const [running, colours] = await Promise.all([
      this.tx.query(sql<SeatedGame>`
      SELECT white_id, black_id, red_id, blue_id, stand_ins FROM chess_multiplayer_games
      WHERE (white_id IN (${join(owners)}) OR black_id IN (${join(owners)})
        OR red_id IN (${join(owners)}) OR blue_id IN (${join(owners)})) AND outcome = 'ongoing' AND deleted_at IS NULL`),
      this.tx.query(coloursQuery(owners)),
    ]);
    for (const [ownerId, fact] of facts)
      fact.unfinished = running.filter(
        (row) =>
          [row.white_id, row.black_id, row.red_id, row.blue_id].includes(
            ownerId
          ) && !computerPlays(row, ownerId)
      ).length;
    for (const { owner_id, balance } of colours) {
      const counted = Number(balance);
      assert.ok(
        Number.isSafeInteger(counted),
        'a colour balance counts games',
        { value: balance }
      );
      present(facts.get(owner_id), 'facts.get(owner_id)').colourBalance =
        counted;
    }
    return facts;
  }

  ownedTimeControl(gameId: string, ownerId: string): Promise<string> {
    return rememberRead(
      this.tx,
      `owned-game-clock:${JSON.stringify([ownerId, gameId])}`,
      async () => {
        const [game] = await this.tx.query(sql<
          Pick<MultiplayerGame, 'time_control'>
        >`
          SELECT time_control FROM chess_multiplayer_games WHERE ${ownedGameWhere(gameId, ownerId)}`);
        return requireOwnedGame(game).time_control ?? '';
      },
      (value): value is string => typeof value === 'string'
    );
  }

  async owned(gameId: string, ownerId: string, lockAt?: number) {
    let game = await this.readOwned(gameId, ownerId);
    if (lockAt !== undefined) {
      if (
        await lockOwners(
          this.tx,
          multiplayerPeople(game),
          new Date(lockAt).toISOString()
        )
      )
        game = await this.readOwned(gameId, ownerId);
    }
    return game;
  }

  async lockParticipants(
    owners: readonly string[],
    lockAt: number
  ): Promise<boolean> {
    return lockOwners(this.tx, owners, new Date(lockAt).toISOString());
  }

  async byId(gameId: string) {
    return this.readGame(sql`id = ${gameId} AND deleted_at IS NULL`);
  }

  async status(gameId: string) {
    const [row] = await this.tx.query(
      sql<
        Pick<MultiplayerGame, 'revision' | 'outcome'>
      >`SELECT revision, outcome FROM chess_multiplayer_games WHERE id = ${gameId} AND deleted_at IS NULL`
    );
    return row ?? null;
  }

  private async readGame(where: ReturnType<typeof sql>) {
    const [game] = await this.tx.query(
      sql<MultiplayerGame>`SELECT ${COLUMNS}, turn_times FROM chess_multiplayer_games WHERE ${where}`
    );
    return game === undefined
      ? null
      : hydrateSettledGamePgn(this.tx, takeLoadedTurnTimes(game));
  }

  private async readOwned(gameId: string, ownerId: string) {
    return requireOwnedGame(
      await this.readGame(ownedGameWhere(gameId, ownerId))
    );
  }

  private async persistUpdate(
    before: MultiplayerGame,
    game: MultiplayerGame,
    nowMs: number,
    options?: UpdateRowOptions
  ): Promise<void> {
    assertMutableOrSettledAgreement(before, game);
    const res = await this.tx.run(
      before.outcome === 'ongoing'
        ? updateGameRow(game, before, nowMs, options)
        : updateSettledGameAgreements(game, before.revision, nowMs)
    );
    if (res.changes === 0)
      throw new MutationError(
        'CHESS_GAME_CONFLICT',
        'The multiplayer game changed concurrently.'
      );
  }

  private async prepareFinishedSave(
    before: MultiplayerGame,
    stopped: MultiplayerGame,
    nowMs: number,
    turnTime: string | undefined
  ) {
    let persistRating: (() => Promise<void>) | undefined;
    const game = await rateFinishedGame(this.tx, stopped, nowMs, {
      waitingOwners: standInSides(before).map((s) =>
        multiplayerOwner(before, s)
      ),
      deferPersist: (persist) => {
        persistRating = persist;
      },
    });
    const end = await readAndPrepareEnd(this.tx, game, {
      turnTime,
      isDaily: isDailyTimeControl(game.time_control),
      stakes: stakesOf(game),
      nowMs,
      knownTurnTimes: loadedTurnTimesFor(before),
      toClocks: (raw, rev) =>
        decodeTurnTimes(raw, rev)?.map((e) => e?.remainingMs ?? null),
    });
    return { game, persistRating, end };
  }

  async save(
    before: MultiplayerGame,
    after: MultiplayerGame,
    nowMs: number,
    write: SaveGameWrite
  ): Promise<MultiplayerGame> {
    const { server, publish } = write;
    const ended = justEnded(before, after);
    const decided = pinGameFacts(before, after);
    const stopped =
      ended && write.decidedInRoom !== true
        ? stopMultiplayerClock(before, decided, nowMs)
        : decided;
    const turnTime = write.turnTime ?? unsavedTurnTimes(before, decided);
    const { game, persistRating, end } =
      server && ended
        ? await this.prepareFinishedSave(before, stopped, nowMs, turnTime)
        : { game: stopped, persistRating: undefined, end: null };
    const ratingWrite = persistRating?.();
    const opts = {
      ...(turnTime === undefined ? {} : { turnTime }),
      archived: end !== null,
      clearPgn: end?.writesArchive === true,
    };
    const written = this.persistUpdate(before, game, nowMs, opts);
    if (!server) {
      await written;
      await this.patchSavedPgn(game, ended, false);
      return game;
    }
    const followed = Promise.all([
      end?.archive(),
      ...(ratingWrite === undefined ? [] : [ratingWrite]),
      ...(end === null
        ? []
        : [
            recordThinkingTimes(
              this.tx,
              { ...game, turn_times: end.fullTurnTimes },
              nowMs
            ),
          ]),
      ...publishedStates(game, ended, write.announce).map((s) =>
        this.publishSaved(s, nowMs, publish, !ended)
      ),
      this.afterServerWrite(before, game, nowMs, {
        ended,
        synthetic: publish?.synthetic,
        serverNow: publish?.serverNow,
      }),
    ]);
    await Promise.allSettled([written, followed]);
    await written;
    const [archivedPgn] = await followed;
    await this.patchSavedPgn(game, ended, true, archivedPgn);
    return game;
  }

  private async patchSavedPgn(
    game: MultiplayerGame,
    ended: boolean,
    server: boolean,
    archivedPgn?: () => string
  ) {
    if (
      game.outcome === 'ongoing' ||
      (ended && !archivedPgn) ||
      !hasCapturedImage(this.tx, 'chess_multiplayer_games', game.id)
    )
      return;
    const pgn =
      archivedPgn?.() ??
      (server && game.pgn === ''
        ? (await hydrateSettledGamePgn(this.tx, game)).pgn
        : game.pgn);
    if (pgn.length > 0)
      patchCapturedImage(this.tx, 'chess_multiplayer_games', game.id, { pgn });
  }

  private publishSaved(
    game: MultiplayerGame,
    nowMs: number,
    publish: SaveGameWrite['publish'],
    hydrateSettled: boolean
  ) {
    if (publish === undefined) return Promise.resolve();
    const env = {
      now: () => new Date(nowMs),
      createId: publish.createId,
      ...(publish.serverNow ? { serverNow: publish.serverNow } : {}),
    };
    return publishMatchGame({ tx: this.tx, env }, game, { hydrateSettled });
  }

  private async afterServerWrite(
    before: MultiplayerGame,
    game: MultiplayerGame,
    nowMs: number,
    options: {
      readonly ended: boolean;
      readonly synthetic?: boolean | undefined;
      readonly serverNow?: (() => Date) | undefined;
    }
  ): Promise<void> {
    const was = standInSides(before);
    const now = standInSides(game);
    await Promise.all([
      recordGameTransition(this.tx, {
        before,
        after: game,
        nowMs,
        ...(options.synthetic === undefined
          ? {}
          : { synthetic: options.synthetic }),
      }),
      changeAvailabilities(this.tx, {
        ownerIds: options.ended
          ? stayedPeople(before)
          : now
              .filter((s) => !was.includes(s))
              .map((s) => multiplayerOwner(game, s)),
        available: true,
        nowMs,
      }),
      changeAvailabilities(this.tx, {
        ownerIds: was
          .filter((s) => !now.includes(s))
          .map((s) => multiplayerOwner(game, s)),
        available: false,
        nowMs,
      }),
      scheduleMultiplayerDeadline(this.tx, game, nowMs),
      scheduleMultiplayerNotices(
        this.tx,
        { before, after: game },
        nowMs,
        options.serverNow
      ),
    ]);
  }

  async readReceipt(ownerId: string, requestId: string) {
    return readMultiplayerCommandReceipt(this.tx, ownerId, requestId);
  }

  checkReceipt(
    receipt: { readonly game_id: string; readonly kind: string } | undefined,
    gameId: string,
    kind: string
  ) {
    if (receipt === undefined) return false;
    if (receipt.game_id !== gameId || receipt.kind !== kind)
      throw new MutationError(
        'CHESS_REQUEST_REUSED',
        'That request belongs to another multiplayer command.'
      );
    return true;
  }

  async repeated(
    ownerId: string,
    requestId: string,
    gameId: string,
    kind: string
  ) {
    return this.checkReceipt(
      await this.readReceipt(ownerId, requestId),
      gameId,
      kind
    );
  }

  async remember(
    ownerId: string,
    requestId: string,
    gameId: string,
    kind: string
  ) {
    await this.tx.run(sql`INSERT INTO chess_multiplayer_commands (id, owner_id, request_id, game_id, kind)
      VALUES (${commandReceiptId(ownerId, requestId)}, ${ownerId}, ${requestId}, ${gameId}, ${kind})`);
  }
}
