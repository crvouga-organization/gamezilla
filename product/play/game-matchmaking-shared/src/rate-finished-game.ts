import { present } from '@platform/assert-shared/present';
import { primaryBucket } from '@platform/matchmaking-sql-shared/matching';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql, { join } from '@platform/sql-shared/sql';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import {
  OPPONENT_RATING_KEY,
  OPPONENT_SEARCH_SCHEMA,
  OPPONENT_TIME_CONTROL_KEY,
} from '@product/game-matchmaking-search-shared/search-config';
import { isFinished, type MultiplayerGame } from './game-state';
import { matchChoiceOf, stakesOf } from './match-choice';
import { standInSides } from './match-turn-limit';
import { matchWinners } from './match-winners';
import { rateMultiplayerRound } from './multiplayer-rating';
import { multiplayerOwner, multiplayerSides } from './multiplayer-roster';
import { MultiplayerRatingRepository } from './rating-repository';
import type { MultiplayerRatingPool } from './time-control';

type Score = 0 | 0.5 | 1;

const DEFAULT_BUCKET_WIDTH = 50;

function parseWaitingData(raw: unknown): Record<string, unknown> | null {
  const value: unknown = typeof raw === 'string' ? JSON.parse(raw) : raw;
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : null;
}

async function refreshWaitingRatings(
  tx: SqlTx,
  args: {
    readonly ratings: ReadonlyMap<string, number>;
    readonly ratingPool: MultiplayerRatingPool;
    readonly nowMs: number;
  }
): Promise<void> {
  const owners: readonly string[] = [...args.ratings.keys()].sort();
  if (owners.length === 0) return;
  const rows = await tx.query(sql<{
    readonly id: string;
    readonly owner_id: string;
    readonly data: unknown;
  }>`SELECT w.id, w.owner_id, w.data
    FROM matchmaking_waiting AS w
    JOIN matchmaking_owners AS o ON o.id = w.owner_id AND o.current_id = w.id
    WHERE w.owner_id IN (${join(owners)})
      AND w.deleted_at IS NULL
      AND o.available = ${true}`);
  if (rows.length === 0) return;
  const iso = new Date(args.nowMs).toISOString();
  const bucketWidth =
    OPPONENT_SEARCH_SCHEMA.bucketWidth ?? DEFAULT_BUCKET_WIDTH;
  const writes = rows.flatMap((row) => {
    const nextRating = args.ratings.get(row.owner_id);
    const data = parseWaitingData(row.data);
    if (nextRating === undefined || data === null) return [];
    const timeControl = data[OPPONENT_TIME_CONTROL_KEY];
    if (
      typeof timeControl !== 'string' ||
      matchChoiceOf(timeControl)?.ratingPool !== args.ratingPool ||
      data[OPPONENT_RATING_KEY] === nextRating
    )
      return [];
    return [
      tx.run(sql`UPDATE matchmaking_waiting
        SET data = ${JSON.stringify({ ...data, [OPPONENT_RATING_KEY]: nextRating })},
            primary_rating = ${nextRating},
            primary_bucket = ${primaryBucket(nextRating, bucketWidth)},
            updated_at = ${iso}
        WHERE id = ${row.id} AND deleted_at IS NULL`),
    ];
  });
  if (writes.length === 0) return;
  await Promise.allSettled(writes);
  await Promise.all(writes);
}

function scoreOf(
  winners: readonly GameSide[],
  side: GameSide,
  opponent: GameSide
): Score {
  const won = winners.includes(side);
  if (won === winners.includes(opponent)) return 0.5;
  return won ? 1 : 0;
}

export function pairScore(
  game: Pick<MultiplayerGame, 'outcome' | 'winners' | 'stand_ins'>,
  side: GameSide,
  opponent: GameSide
): Score | null {
  const left = standInSides(game);
  if (left.includes(side)) return left.includes(opponent) ? null : 0;
  if (left.includes(opponent)) return 1;
  return scoreOf(matchWinners(game), side, opponent);
}

type RatingUpdate = {
  readonly ownerId: string;
  readonly speed: MultiplayerRatingPool;
  readonly rating: ReturnType<typeof rateMultiplayerRound>;
};

async function persistRatedUpdates(
  tx: SqlTx,
  args: {
    readonly ratings: MultiplayerRatingRepository;
    readonly updates: readonly RatingUpdate[];
    readonly ratingPool: MultiplayerRatingPool;
    readonly waitingOwners: readonly string[];
    readonly nowMs: number;
  }
): Promise<void> {
  const waitingSet = new Set(args.waitingOwners);
  const waitingRatings = new Map(
    args.updates
      .filter(({ ownerId }) => waitingSet.has(ownerId))
      .map(({ ownerId, rating }) => [ownerId, rating.rating] as const)
  );
  const writes: Promise<unknown>[] = [
    args.ratings.writeMany(args.updates, args.nowMs),
  ];
  if (waitingRatings.size > 0)
    writes.push(
      refreshWaitingRatings(tx, {
        ratings: waitingRatings,
        ratingPool: args.ratingPool,
        nowMs: args.nowMs,
      })
    );
  await Promise.allSettled(writes);
  await Promise.all(writes);
}

function finishRatingPersist(
  persist: () => Promise<void>,
  deferPersist: ((persist: () => Promise<void>) => void) | undefined
): Promise<void> | undefined {
  if (deferPersist === undefined) return persist();
  deferPersist(persist);
  return undefined;
}

function computeRatingUpdates(args: {
  readonly game: MultiplayerGame;
  readonly sides: readonly GameSide[];
  readonly owners: readonly string[];
  readonly prior: readonly ReturnType<typeof rateMultiplayerRound>[];
  readonly ratingPool: MultiplayerRatingPool;
}): {
  readonly deltas: Partial<MultiplayerGame>;
  readonly updates: RatingUpdate[];
} {
  const { game, sides, owners, prior, ratingPool } = args;
  const deltas: Partial<MultiplayerGame> = {};
  const updates: RatingUpdate[] = [];
  for (const [index, side] of sides.entries()) {
    const player = present(prior[index], 'prior[index]');
    const results = sides.flatMap((opponent, other) => {
      if (other === index) return [];
      const score = pairScore(game, side, opponent);
      return score === null
        ? []
        : [{ opponent: present(prior[other], 'prior[other]'), score }];
    });
    const next = rateMultiplayerRound(player, results);
    updates.push({
      ownerId: present(owners[index], 'owners[index]'),
      speed: ratingPool,
      rating: next,
    });
    Object.assign(deltas, {
      [`${side}_rating_diff`]: next.rating - player.rating,
    });
  }
  return { deltas, updates };
}

export async function rateFinishedGame(
  tx: SqlTx,
  game: MultiplayerGame,
  nowMs: number,
  options?: {
    readonly waitingOwners?: readonly string[];
    readonly deferPersist?: (persist: () => Promise<void>) => void;
  }
): Promise<MultiplayerGame> {
  const control = matchChoiceOf(game.time_control);
  if (control === null || !isFinished(game.outcome)) return game;
  const ratings = new MultiplayerRatingRepository(tx);
  const sides = multiplayerSides(game);
  const owners = sides.map((side) => multiplayerOwner(game, side));
  if (stakesOf(game) === 'casual') {
    await finishRatingPersist(
      () => ratings.countCasualMany(owners, control.ratingPool, nowMs),
      options?.deferPersist
    );
    return game;
  }
  const priorByOwner = await ratings.readManyForUpdate(
    owners,
    control.ratingPool,
    nowMs
  );
  const prior = owners.map((ownerId) =>
    present(priorByOwner.get(ownerId), 'priorByOwner.get(ownerId)')
  );
  const { deltas, updates } = computeRatingUpdates({
    game,
    sides,
    owners,
    prior,
    ratingPool: control.ratingPool,
  });
  await finishRatingPersist(
    () =>
      persistRatedUpdates(tx, {
        ratings,
        updates,
        ratingPool: control.ratingPool,
        waitingOwners: options?.waitingOwners ?? [],
        nowMs,
      }),
    options?.deferPersist
  );
  return { ...game, ...deltas };
}
