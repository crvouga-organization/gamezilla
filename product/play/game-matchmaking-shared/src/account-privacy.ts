import { changeAvailability } from '@platform/matchmaking-sql-shared/owner-repository';
import sql, { join } from '@platform/sql-shared/sql';
import { runSqlChunks } from '@platform/sql-shared/sql-batches';
import type { MutationCtx } from '@platform/sync-engine-shared/mutations-types';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import { withdrawFromGame } from './game-decisions';
import { MultiplayerGameRepository } from './game-repository';
import type { MultiplayerGame } from './game-state';
import { runLiveMatchCommand } from './live-match-command';
import { isDoAuthoritativeTurnGame } from './match-intent';
import { settleMultiplayerClock } from './multiplayer-clock';
import { publishMatchGame } from './publish-match-game';
import { projectOpponentSearch } from './search-projection';

type AccountGame = { readonly id: string };

function playedInRoom(rules: TurnGames, game: MultiplayerGame): boolean {
  return (
    rules.simulation(rules.forPosition(game.fen).id) !== undefined ||
    isDoAuthoritativeTurnGame(game, rules)
  );
}

async function withdrawnInRoom(
  ctx: MutationCtx,
  rules: TurnGames,
  stored: MultiplayerGame
): Promise<MultiplayerGame | null> {
  const rooms = ctx.env.rooms;
  if (rooms === undefined || !playedInRoom(rules, stored)) return null;
  return runLiveMatchCommand(
    { rooms, games: new MultiplayerGameRepository(ctx.tx) },
    stored,
    { kind: 'withdraw', actorId: ctx.env.actorId },
    `account-deletion:${stored.id}`
  );
}

async function withdrawFromGames(
  ctx: MutationCtx,
  rules: TurnGames,
  games: readonly AccountGame[],
  nowMs: number
): Promise<void> {
  const repository = new MultiplayerGameRepository(ctx.tx);
  for (const row of games) {
    const stored = await repository.owned(
      row.id,
      ctx.env.actorId,
      ctx.env.serverNow === undefined ? undefined : nowMs
    );
    const decided = await withdrawnInRoom(ctx, rules, stored);
    const game = decided ?? settleMultiplayerClock(stored, nowMs, rules);
    await repository.save(
      stored,
      withdrawFromGame(game, ctx.env.actorId),
      nowMs,
      {
        server: ctx.env.serverNow !== undefined,
        decidedInRoom: decided !== null,
        publish: ctx.env,
      }
    );
  }
}

export async function eraseFairPlay({
  tx,
  env,
}: Pick<MutationCtx, 'tx' | 'env'>): Promise<void> {
  await tx.run(sql`UPDATE chess_multiplayer_thinking_times
    SET game_id = NULL, owner_id = NULL, side = NULL, turns = NULL,
      median_ms = NULL, spread_permille = NULL, quick_permille = NULL
    WHERE owner_id = ${env.actorId}`);
  await tx.run(sql`UPDATE chess_multiplayer_reports
    SET game_id = NULL, reporter_id = NULL, subject_id = NULL
    WHERE reporter_id = ${env.actorId} OR subject_id = ${env.actorId}`);
}

export async function withdrawMultiplayer(
  ctx: MutationCtx,
  loadTurnGames: () => Promise<TurnGames>
): Promise<void> {
  const nowMs = (ctx.env.serverNow ?? ctx.env.now)().getTime();
  const games =
    await ctx.tx.query(sql<AccountGame>`SELECT id FROM chess_multiplayer_games
    WHERE (white_id = ${ctx.env.actorId} OR black_id = ${ctx.env.actorId} OR red_id = ${ctx.env.actorId} OR blue_id = ${ctx.env.actorId}) AND outcome = 'ongoing' AND deleted_at IS NULL`);
  if (games.length > 0)
    await withdrawFromGames(ctx, await loadTurnGames(), games, nowMs);
  if (ctx.env.serverNow !== undefined) {
    await changeAvailability(ctx.tx, {
      ownerId: ctx.env.actorId,
      available: false,
      nowMs,
    });
    await projectOpponentSearch(ctx.tx, ctx.env.actorId, nowMs);
  }
  const iso = new Date(nowMs).toISOString();
  await clearAgreements(ctx, iso);
  await ctx.tx.run(sql`UPDATE chess_opponent_searches SET standing = 'ended', deleted_at = ${iso}
    WHERE owner_id = ${ctx.env.actorId}`);
  await ctx.tx.run(
    sql`UPDATE chess_multiplayer_players SET deleted_at = ${iso} WHERE owner_id = ${ctx.env.actorId}`
  );
}

async function clearAgreements(ctx: MutationCtx, iso: string): Promise<void> {
  const affected = await ctx.tx.query(sql<{
    id: string;
  }>`SELECT id FROM chess_multiplayer_games
    WHERE (white_id = ${ctx.env.actorId} OR black_id = ${ctx.env.actorId} OR red_id = ${ctx.env.actorId} OR blue_id = ${ctx.env.actorId})
      AND (draw_offer_by <> ${''} OR rematch_offer_by <> ${''} OR draw_votes IS NOT NULL OR rematch_votes IS NOT NULL)`);
  await ctx.tx.run(sql`UPDATE chess_multiplayer_games
    SET revision = CASE WHEN outcome <> 'ongoing' AND (rematch_offer_by <> ${''} OR rematch_votes IS NOT NULL) THEN revision + 1 ELSE revision END,
      draw_offer_by = ${''}, rematch_offer_by = ${''}, draw_votes = ${null}, rematch_votes = ${null}, updated_at = ${iso}
    WHERE white_id = ${ctx.env.actorId} OR black_id = ${ctx.env.actorId} OR red_id = ${ctx.env.actorId} OR blue_id = ${ctx.env.actorId}`);
  if (ctx.env.serverNow === undefined) return;
  const games = new MultiplayerGameRepository(ctx.tx);
  for (const row of affected) {
    const game = await games.byId(row.id);
    if (game !== null) await publishMatchGame(ctx, game);
  }
}

async function purgeSettledHidden(
  ctx: MutationCtx,
  settledIds: readonly string[]
): Promise<void> {
  const iso = (ctx.env.serverNow ?? ctx.env.now)().toISOString();
  await runSqlChunks(settledIds, 200, async (chunk) => {
    await ctx.tx.run(
      sql`UPDATE chess_multiplayer_hidden
          SET hidden = ${''}, updated_at = ${iso}, deleted_at = ${iso}
          WHERE game_id IN (${join(chunk)}) AND deleted_at IS NULL`
    );
  });
}

async function scrubPlayerTables(ctx: MutationCtx): Promise<void> {
  const actorId = ctx.env.actorId;
  await ctx.tx.run(
    sql`UPDATE chess_multiplayer_players SET owner_id = ${null}, game_id = ${null} WHERE owner_id = ${actorId}`
  );
  await ctx.tx.run(
    sql`UPDATE chess_opponent_searches SET owner_id = ${null}, search_id = ${null}, match_id = ${null}, formulas = ${null} WHERE owner_id = ${actorId}`
  );
  await ctx.tx.run(
    sql`UPDATE chess_multiplayer_ratings SET owner_id = ${null} WHERE owner_id = ${actorId}`
  );
  await ctx.tx.run(
    sql`UPDATE chess_multiplayer_games SET draw_offer_by = ${''}, rematch_offer_by = ${''}, draw_votes = ${null}, rematch_votes = ${null}
    WHERE draw_offer_by = ${actorId} OR rematch_offer_by = ${actorId}`
  );
  await ctx.tx.run(
    sql`UPDATE chess_multiplayer_commands SET owner_id = ${null}, request_id = ${null}, game_id = ${null}, kind = ${null} WHERE owner_id = ${actorId}`
  );
  await ctx.tx.run(
    sql`UPDATE chess_multiplayer_setups SET owner_id = ${null}, setup = ${''} WHERE owner_id = ${actorId}`
  );
  await ctx.tx.run(
    sql`UPDATE chess_multiplayer_hands SET owner_id = ${null}, hand = ${''} WHERE owner_id = ${actorId}`
  );
}

export async function eraseMultiplayer(ctx: MutationCtx): Promise<void> {
  const actorId = ctx.env.actorId;
  const games = await ctx.tx.query(sql<{ id: string; outcome: string }>`
    SELECT id, outcome FROM chess_multiplayer_games
    WHERE white_id = ${actorId} OR black_id = ${actorId} OR red_id = ${actorId} OR blue_id = ${actorId}`);
  await runSqlChunks(
    games.map((game) => game.id),
    200,
    async (chunk) => {
      await ctx.tx.run(sql`UPDATE chess_multiplayer_games
        SET white_id = CASE WHEN white_id = ${actorId} THEN 'deleted:' || id || ':white' ELSE white_id END,
          black_id = CASE WHEN black_id = ${actorId} THEN 'deleted:' || id || ':black' ELSE black_id END,
          red_id = CASE WHEN red_id = ${actorId} THEN 'deleted:' || id || ':red' ELSE red_id END,
          blue_id = CASE WHEN blue_id = ${actorId} THEN 'deleted:' || id || ':blue' ELSE blue_id END,
          revision = CASE WHEN outcome <> 'ongoing' THEN revision + 1 ELSE revision END,
          draw_offer_by = ${''}, rematch_offer_by = ${''}, draw_votes = ${null}, rematch_votes = ${null}
        WHERE id IN (${join(chunk)})`);
    }
  );
  await purgeSettledHidden(
    ctx,
    games.filter((g) => g.outcome !== 'ongoing').map((g) => g.id)
  );
  if (ctx.env.serverNow !== undefined) {
    const repository = new MultiplayerGameRepository(ctx.tx);
    for (const game of games) {
      const updated = await repository.byId(game.id);
      if (updated) await publishMatchGame(ctx, updated);
    }
  }
<<<<<<< HEAD
  await scrubPlayerTables(ctx);
||||||| parent of aa88ae5a00 (feat(play): find matches that may have had engine help, for a person to look at)
  await ctx.tx.run(
    sql`UPDATE chess_multiplayer_players SET owner_id = ${null}, game_id = ${null} WHERE owner_id = ${ctx.env.actorId}`
  );
  await ctx.tx.run(
    sql`UPDATE chess_opponent_searches SET owner_id = ${null}, search_id = ${null}, match_id = ${null}, formulas = ${null} WHERE owner_id = ${ctx.env.actorId}`
  );
  await ctx.tx.run(
    sql`UPDATE chess_multiplayer_ratings SET owner_id = ${null} WHERE owner_id = ${ctx.env.actorId}`
  );
  await ctx.tx.run(
    sql`UPDATE chess_multiplayer_games SET draw_offer_by = ${''}, rematch_offer_by = ${''}, draw_votes = ${null}, rematch_votes = ${null}
    WHERE draw_offer_by = ${ctx.env.actorId} OR rematch_offer_by = ${ctx.env.actorId}`
  );
  await ctx.tx.run(
    sql`UPDATE chess_multiplayer_commands SET owner_id = ${null}, request_id = ${null}, game_id = ${null}, kind = ${null} WHERE owner_id = ${ctx.env.actorId}`
  );
  await ctx.tx.run(
    sql`UPDATE chess_multiplayer_setups SET owner_id = ${null}, setup = ${''} WHERE owner_id = ${ctx.env.actorId}`
  );
  await ctx.tx.run(
    sql`UPDATE chess_multiplayer_hands SET owner_id = ${null}, hand = ${''} WHERE owner_id = ${ctx.env.actorId}`
  );
=======
  await ctx.tx.run(
    sql`UPDATE chess_multiplayer_players SET owner_id = ${null}, game_id = ${null} WHERE owner_id = ${ctx.env.actorId}`
  );
  await ctx.tx.run(
    sql`UPDATE chess_opponent_searches SET owner_id = ${null}, search_id = ${null}, match_id = ${null}, formulas = ${null} WHERE owner_id = ${ctx.env.actorId}`
  );
  await ctx.tx.run(
    sql`UPDATE chess_multiplayer_ratings SET owner_id = ${null} WHERE owner_id = ${ctx.env.actorId}`
  );
  await ctx.tx.run(
    sql`UPDATE chess_multiplayer_games SET draw_offer_by = ${''}, rematch_offer_by = ${''}, draw_votes = ${null}, rematch_votes = ${null}
    WHERE draw_offer_by = ${ctx.env.actorId} OR rematch_offer_by = ${ctx.env.actorId}`
  );
  await ctx.tx.run(
    sql`UPDATE chess_multiplayer_commands SET owner_id = ${null}, request_id = ${null}, game_id = ${null}, kind = ${null} WHERE owner_id = ${ctx.env.actorId}`
  );
  await ctx.tx.run(
    sql`UPDATE chess_multiplayer_setups SET owner_id = ${null}, setup = ${''} WHERE owner_id = ${ctx.env.actorId}`
  );
  await ctx.tx.run(
    sql`UPDATE chess_multiplayer_hands SET owner_id = ${null}, hand = ${''} WHERE owner_id = ${ctx.env.actorId}`
  );
  await eraseFairPlay(ctx);
>>>>>>> aa88ae5a00 (feat(play): find matches that may have had engine help, for a person to look at)
}
