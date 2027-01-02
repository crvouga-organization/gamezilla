import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import {
  changeAvailabilities,
  lockOwners,
} from '@platform/matchmaking-sql-shared/owner-repository';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql, { idents, join } from '@platform/sql-shared/sql';
import {
  hasCapturedImage,
  patchCapturedImage,
} from '@platform/sync-engine-shared/captured-image';
import { rememberRead } from '@platform/sync-engine-shared/define-mutation';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import {
  hydrateSettledGamePgn,
  loadedTurnTimesFor,
  readAndPrepareEnd,
  takeLoadedTurnTimes,
} from '@product/match-history-shared/match-history-archive';
import { prefetchMultiplayerTopics } from '@product/match-projection-shared/multiplayer-topics';
import { sqlWindowStartIso } from '@product/permissions-shared/ledger-time';
import { begunGamesSql } from '@product/permissions-shared/matched-game-allowance';
import { commandReceiptId } from './durable-names';
import { coloursQuery } from './game-colours';
import {
  assertMutableOrSettledAgreement,
  pinGameFacts,
  type UpdateRowOptions,
  updateGameRow,
  updateSettledGameAgreements,
} from './game-row-updates';
import {
  ownedGameWhere,
  readOwnedGameAhead,
  readOwnedTimeControl,
  readPreparedSearchLimits,
  readSearchLimits,
  requireOwnedGame,
  type SeatedGame,
} from './game-search-reads';
import type { MultiplayerGame } from './game-state';
import { MULTIPLAYER_GAME_COLUMNS } from './game-state';
import { matchChoiceOf, stakesOf } from './match-choice';
import { computerPlays, standInSides, stayedPeople } from './match-turn-limit';
import { decodeTurnTimes, stopMultiplayerClock } from './multiplayer-clock';
import { scheduleMultiplayerDeadline } from './multiplayer-deadline';
import { scheduleMultiplayerNotices } from './multiplayer-notices';
import type { MultiplayerRating } from './multiplayer-rating';
import { multiplayerOwner, multiplayerPeople } from './multiplayer-roster';
import { publishMatchGame, settledCapturedPatch } from './publish-match-game';
import { rateFinishedGame, recordThinkingTimes } from './rate-finished-game';
import { lockOwnersAndRatingsForUpdate } from './rating-repository';
import { recordGameTransition } from './telemetry';
import { isDailyTimeControl } from './time-control';

const COLUMNS = idents(MULTIPLAYER_GAME_COLUMNS);

export type MultiplayerOwnerFacts = {
  readonly unfinished: number;
  readonly colourBalance: number;
};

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

type SaveGameWrite = {
  readonly server: boolean;
  readonly decidedInRoom?: boolean;
  readonly turnTime?: string | undefined;
  readonly announce?: MultiplayerGame;
  readonly prelockedRatings?: ReadonlyMap<string, MultiplayerRating>;
  readonly publish?: {
    readonly createId: () => string;
    readonly serverNow?: () => Date;
    readonly synthetic?: boolean;
  };
};

export class MultiplayerGameRepository {
  constructor(private readonly tx: SqlTx) {}

  async unfinishedCount(ownerId: string): Promise<number> {
    const rows = await this.tx.query(sql<SeatedGame>`
      SELECT white_id, black_id, red_id, blue_id, stand_ins FROM chess_multiplayer_games
      WHERE (white_id = ${ownerId} OR black_id = ${ownerId} OR red_id = ${ownerId} OR blue_id = ${ownerId}) AND outcome = 'ongoing' AND deleted_at IS NULL`);
    return rows.filter((row) => !computerPlays(row, ownerId)).length;
  }

  searchLimits(ownerId: string, sinceMs: number) {
    return readSearchLimits(this.tx, ownerId, sinceMs);
  }

  preparedSearchLimits(ownerId: string, sinceMs: number) {
    return readPreparedSearchLimits(this.tx, ownerId, sinceMs);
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

  ownedTimeControl(gameId: string, ownerId: string) {
    return readOwnedTimeControl(this.tx, gameId, ownerId);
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

  async ownedWithRatings(gameId: string, ownerId: string, lockAt: number) {
    const [prefetched] = await readOwnedGameAhead(this.tx, gameId, ownerId);
    let game = requireOwnedGame(
      prefetched === undefined
        ? null
        : await hydrateSettledGamePgn(
            this.tx,
            takeLoadedTurnTimes({ ...prefetched })
          )
    );
    const pool =
      game.outcome === 'ongoing' && stakesOf(game) === 'rated'
        ? matchChoiceOf(game.time_control)?.ratingPool
        : undefined;
    if (pool === undefined) {
      if (
        await lockOwners(
          this.tx,
          multiplayerPeople(game),
          new Date(lockAt).toISOString()
        )
      )
        game = await this.readOwned(gameId, ownerId);
      return { game, prelockedRatings: undefined };
    }
    const { insertedOwner, ratings } = await lockOwnersAndRatingsForUpdate(
      this.tx,
      multiplayerPeople(game),
      pool,
      lockAt
    );
    if (insertedOwner) game = await this.readOwned(gameId, ownerId);
    return { game, prelockedRatings: ratings };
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
    options: {
      readonly turnTime: string | undefined;
      readonly prelockedRatings?: ReadonlyMap<string, MultiplayerRating>;
    }
  ) {
    let persistRating: (() => Promise<void>) | undefined;
    const game = await rateFinishedGame(this.tx, stopped, nowMs, {
      waitingOwners: standInSides(before).map((s) =>
        multiplayerOwner(before, s)
      ),
      deferPersist: (persist) => {
        persistRating = persist;
      },
      ...(options.prelockedRatings === undefined
        ? {}
        : { prelockedRatings: options.prelockedRatings }),
    });
    const end = await readAndPrepareEnd(this.tx, game, {
      turnTime: options.turnTime,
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
        ? await this.prepareFinishedSave(before, stopped, nowMs, {
            turnTime,
            ...(write.prelockedRatings === undefined
              ? {}
              : { prelockedRatings: write.prelockedRatings }),
          })
        : { game: stopped, persistRating: undefined, end: null };
    const ratingWrite = persistRating?.();
    const opts: UpdateRowOptions = {
      ...(turnTime === undefined ? {} : { turnTime }),
      archived: end !== null,
      clearPgn: end?.writesArchive === true,
      ...(end === null ? {} : { compaction: end.compaction }),
    };
    const written = this.persistUpdate(before, game, nowMs, opts);
    if (!server) {
      await written;
      await this.patchSavedPgn(game, ended, false);
      return game;
    }
    const followed = this.runServerFollowUps(before, game, nowMs, {
      ended,
      end,
      ratingWrite,
      announce: write.announce,
      publish,
    });
    await Promise.allSettled([written, followed]);
    await written;
    const [archivedPgn] = await followed;
    await this.patchSavedPgn(game, ended, true, archivedPgn);
    return game;
  }

  private runServerFollowUps(
    before: MultiplayerGame,
    game: MultiplayerGame,
    nowMs: number,
    ctx: {
      readonly ended: boolean;
      readonly end: Awaited<ReturnType<typeof readAndPrepareEnd>> | null;
      readonly ratingWrite: Promise<void> | undefined;
      readonly announce: MultiplayerGame | undefined;
      readonly publish: SaveGameWrite['publish'];
    }
  ) {
    return Promise.all([
      ctx.end?.archive(),
      ...(ctx.ratingWrite === undefined ? [] : [ctx.ratingWrite]),
      ...(ctx.end === null
        ? []
        : [
            recordThinkingTimes(
              this.tx,
              { ...game, turn_times: ctx.end.fullTurnTimes },
              nowMs
            ),
          ]),
      ...(ctx.ended
        ? [prefetchMultiplayerTopics(this.tx, multiplayerPeople(game))]
        : []),
      ...publishedStates(game, ctx.ended, ctx.announce).map((s) =>
        this.publishSaved(s, nowMs, ctx.publish, !ctx.ended)
      ),
      this.afterServerWrite(before, game, nowMs, {
        ended: ctx.ended,
        synthetic: ctx.publish?.synthetic,
        serverNow: ctx.publish?.serverNow,
      }),
    ]);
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
    const hydrated =
      archivedPgn !== undefined
        ? { ...game, pgn: archivedPgn() }
        : server && (game.pgn === '' || game.fen === '')
          ? await hydrateSettledGamePgn(this.tx, game)
          : game;
    const patch = settledCapturedPatch(hydrated);
    if (Object.keys(patch).length > 0)
      patchCapturedImage(this.tx, 'chess_multiplayer_games', game.id, patch);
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
