import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import {
  changeAvailabilities,
  lockOwners,
} from '@platform/matchmaking-sql-shared/owner-repository';
import { emitTamperRefusal } from '@platform/room-shared/types';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql, { idents, join } from '@platform/sql-shared/sql';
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
import type { MultiplayerGame } from './game-state';
import {
  MULTIPLAYER_GAME_COLUMNS,
  RATING_DIFF_KEYS,
  SETTLED_IMMUTABLE_KEYS,
} from './game-state';
import { stakesOf } from './match-choice';
import { computerPlays, standInSides, stayedPeople } from './match-turn-limit';
import { decodeTurnTimes, stopMultiplayerClock } from './multiplayer-clock';
import { scheduleMultiplayerDeadline } from './multiplayer-deadline';
import { scheduleMultiplayerNotices } from './multiplayer-notices';
import { multiplayerOwner, multiplayerPeople } from './multiplayer-roster';
import { publishMatchGame } from './publish-match-game';
import { rateFinishedGame, recordThinkingTimes } from './rate-finished-game';
import { recordGameTransition } from './telemetry';
import { isDailyTimeControl } from './time-control';

const COLUMNS = idents(MULTIPLAYER_GAME_COLUMNS);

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

function isMultiplayerCommandReceipt(
  value: unknown
): value is MultiplayerCommandReceipt | undefined {
  return (
    value === undefined ||
    (typeof value === 'object' &&
      value !== null &&
      'game_id' in value &&
      'kind' in value)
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
    isMultiplayerCommandReceipt
  );
}

function endsGame(before: MultiplayerGame, after: MultiplayerGame): boolean {
  return before.outcome === 'ongoing' && after.outcome !== 'ongoing';
}

function unsavedTurnTimes(
  before: MultiplayerGame,
  after: MultiplayerGame
): string | undefined {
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

function assertRowUpdated(changes: number): void {
  if (changes === 0)
    throw new MutationError(
      'CHESS_GAME_CONFLICT',
      'The multiplayer game changed concurrently.'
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

const COLOUR_BALANCE_WINDOW = 20;

function coloursQuery(owners: readonly string[]) {
  return sql<{
    readonly owner_id: string;
    readonly balance: unknown;
  }>`WITH white_recent AS (
    SELECT white_id AS owner_id, 1 AS step, ROW_NUMBER() OVER (PARTITION BY white_id ORDER BY created_at DESC) AS rn
    FROM chess_multiplayer_games
    WHERE white_id IN (${join(owners)}) AND outcome NOT IN ('ongoing', 'aborted') AND deleted_at IS NULL
  ),
  black_recent AS (
    SELECT black_id AS owner_id, -1 AS step, ROW_NUMBER() OVER (PARTITION BY black_id ORDER BY created_at DESC) AS rn
    FROM chess_multiplayer_games
    WHERE black_id IN (${join(owners)}) AND outcome NOT IN ('ongoing', 'aborted') AND deleted_at IS NULL
  ),
  played AS (
    SELECT owner_id, step FROM white_recent WHERE rn <= ${COLOUR_BALANCE_WINDOW}
    UNION ALL
    SELECT owner_id, step FROM black_recent WHERE rn <= ${COLOUR_BALANCE_WINDOW}
  )
  SELECT played.owner_id, SUM(played.step) AS balance FROM played GROUP BY played.owner_id`;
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

  async owned(
    gameId: string,
    ownerId: string,
    lockAt?: number
  ): Promise<MultiplayerGame> {
    let game = await this.readOwned(gameId, ownerId);
    if (lockAt !== undefined) {
      const inserted = await lockOwners(
        this.tx,
        multiplayerPeople(game),
        new Date(lockAt).toISOString()
      );
      if (inserted) game = await this.readOwned(gameId, ownerId);
    }
    return game;
  }

  async lockParticipants(
    owners: readonly string[],
    lockAt: number
  ): Promise<boolean> {
    return lockOwners(this.tx, owners, new Date(lockAt).toISOString());
  }

  async byId(gameId: string): Promise<MultiplayerGame | null> {
    const [game] =
      await this.tx.query(sql<MultiplayerGame>`SELECT ${COLUMNS}, turn_times
      FROM chess_multiplayer_games WHERE id = ${gameId} AND deleted_at IS NULL`);
    return game === undefined
      ? null
      : hydrateSettledGamePgn(this.tx, takeLoadedTurnTimes(game));
  }

  async status(
    gameId: string
  ): Promise<Pick<MultiplayerGame, 'revision' | 'outcome'> | null> {
    const query = sql<
      Pick<MultiplayerGame, 'revision' | 'outcome'>
    >`SELECT revision, outcome FROM chess_multiplayer_games WHERE id = ${gameId} AND deleted_at IS NULL`;
    return (await this.tx.query(query))[0] ?? null;
  }

  private async readOwned(
    gameId: string,
    ownerId: string
  ): Promise<MultiplayerGame> {
    const rows =
      await this.tx.query(sql<MultiplayerGame>`SELECT ${COLUMNS}, turn_times
      FROM chess_multiplayer_games
      WHERE id = ${gameId} AND (white_id = ${ownerId} OR black_id = ${ownerId} OR red_id = ${ownerId} OR blue_id = ${ownerId}) AND deleted_at IS NULL`);
    const game = rows[0];
    if (game === undefined)
      throw new MutationError(
        'CHESS_GAME_UNAVAILABLE',
        'No multiplayer game is available to you.'
      );
    return hydrateSettledGamePgn(this.tx, takeLoadedTurnTimes(game));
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
    assertRowUpdated(res.changes);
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

  private endFollowUps(
    game: MultiplayerGame,
    nowMs: number,
    end: Awaited<ReturnType<typeof readAndPrepareEnd>> | null
  ): Promise<void>[] {
    if (end === null) return [];
    const timed = { ...game, turn_times: end.fullTurnTimes };
    return [end.archive(), recordThinkingTimes(this.tx, timed, nowMs)];
  }

  async save(
    before: MultiplayerGame,
    after: MultiplayerGame,
    nowMs: number,
    write: SaveGameWrite
  ): Promise<MultiplayerGame> {
    const { server, publish } = write;
    const ended = endsGame(before, after);
    const decided = pinGameFacts(before, after);
    const stopped =
      ended && write.decidedInRoom !== true
        ? stopMultiplayerClock(before, decided, nowMs)
        : decided;
    const turnTime = write.turnTime ?? unsavedTurnTimes(before, decided);
    const finished =
      server && ended
        ? await this.prepareFinishedSave(before, stopped, nowMs, turnTime)
        : { game: stopped, persistRating: undefined, end: null };
    const { game, persistRating, end } = finished;
    const ratingWrite = persistRating?.();
    const opts = {
      ...(turnTime === undefined ? {} : { turnTime }),
      archived: end !== null,
      clearPgn: end?.writesArchive === true,
    };
    const written = this.persistUpdate(before, game, nowMs, opts);
    if (!server) {
      await written;
      return game;
    }
    const followed = Promise.all([
      ...(ratingWrite === undefined ? [] : [ratingWrite]),
      ...this.endFollowUps(game, nowMs, end),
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
    await followed;
    return game;
  }

  private publishSaved(
    game: MultiplayerGame,
    nowMs: number,
    publish: SaveGameWrite['publish'],
    hydrateSettled: boolean
  ): Promise<void> {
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
    await Promise.all([
      recordGameTransition(this.tx, {
        before,
        after: game,
        nowMs,
        ...(options.synthetic === undefined
          ? {}
          : { synthetic: options.synthetic }),
      }),
      this.freePeople(before, game, nowMs, options.ended),
      scheduleMultiplayerDeadline(this.tx, game, nowMs),
      scheduleMultiplayerNotices(
        this.tx,
        { before, after: game },
        nowMs,
        options.serverNow
      ),
    ]);
  }

  private async freePeople(
    before: MultiplayerGame,
    game: MultiplayerGame,
    nowMs: number,
    ended: boolean
  ): Promise<void> {
    const was = standInSides(before);
    const now = standInSides(game);
    const left = now.filter((side) => !was.includes(side));
    const returned = was.filter((side) => !now.includes(side));
    await Promise.all([
      changeAvailabilities(this.tx, {
        ownerIds: ended
          ? stayedPeople(before)
          : left.map((side) => multiplayerOwner(game, side)),
        available: true,
        nowMs,
      }),
      changeAvailabilities(this.tx, {
        ownerIds: returned.map((side) => multiplayerOwner(game, side)),
        available: false,
        nowMs,
      }),
    ]);
  }

  async readReceipt(
    ownerId: string,
    requestId: string
  ): Promise<MultiplayerCommandReceipt | undefined> {
    return readMultiplayerCommandReceipt(this.tx, ownerId, requestId);
  }

  checkReceipt(
    receipt: { readonly game_id: string; readonly kind: string } | undefined,
    gameId: string,
    kind: string
  ): boolean {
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
  ): Promise<boolean> {
    const receipt = await this.readReceipt(ownerId, requestId);
    return this.checkReceipt(receipt, gameId, kind);
  }

  async remember(
    ownerId: string,
    requestId: string,
    gameId: string,
    kind: string
  ): Promise<void> {
    await this.tx.run(sql`INSERT INTO chess_multiplayer_commands (id, owner_id, request_id, game_id, kind)
      VALUES (${JSON.stringify([ownerId, requestId])}, ${ownerId}, ${requestId}, ${gameId}, ${kind})`);
  }
}
