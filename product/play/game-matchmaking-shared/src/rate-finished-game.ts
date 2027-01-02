import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import { primaryBucket } from '@platform/matchmaking-sql-shared/matching';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql, { join } from '@platform/sql-shared/sql';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import {
  OPPONENT_RATING_KEY,
  OPPONENT_SEARCH_SCHEMA,
  OPPONENT_TIME_CONTROL_KEY,
} from '@product/game-matchmaking-search-shared/search-config';
import {
  isFinished,
  type MultiplayerGame,
  type MultiplayerSide,
} from './game-state';
import { matchChoiceOf, stakesOf } from './match-choice';
import { standInSides } from './match-turn-limit';
import { matchWinners } from './match-winners';
import { decodeTurnTimes } from './multiplayer-clock';
import {
  type MultiplayerRating,
  rateMultiplayerRound,
} from './multiplayer-rating';
import { multiplayerOwner, multiplayerSides } from './multiplayer-roster';
import { MultiplayerRatingRepository } from './rating-repository';
import {
  type MultiplayerRatingPool,
  startingMs,
  timeControlOf,
} from './time-control';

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

export async function rateFinishedGame(
  tx: SqlTx,
  game: MultiplayerGame,
  nowMs: number,
  options?: {
    readonly waitingOwners?: readonly string[];
    readonly deferPersist?: (persist: () => Promise<void>) => void;
    readonly prelockedRatings?: ReadonlyMap<string, MultiplayerRating>;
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
  const pool = control.ratingPool;
  const priorByOwner =
    options?.prelockedRatings !== undefined &&
    owners.every((id) => options.prelockedRatings?.has(id))
      ? options.prelockedRatings
      : await ratings.readManyForUpdate(owners, pool, nowMs);
  const prior = owners.map((id) => present(priorByOwner.get(id), 'prior'));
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
      speed: pool,
      rating: next,
    });
    Object.assign(deltas, {
      [`${side}_rating_diff`]: next.rating - player.rating,
    });
  }
  const waitingOwners = options?.waitingOwners ?? [];
  const persist = () =>
    persistRatedUpdates(tx, {
      ratings,
      updates,
      ratingPool: pool,
      waitingOwners,
      nowMs,
    });
  await finishRatingPersist(persist, options?.deferPersist);
  return { ...game, ...deltas };
}

const OPENING_ROUNDS = 5;
const LOW_CLOCK_MS = 20_000;
const LOW_CLOCK_SHARE = 0.15;
const FEWEST_TURNS = 15;
const QUICK_MS = 1_500;

export type ThinkingTimes = {
  readonly turns: number;
  readonly medianMs: number;
  readonly spreadPermille: number;
  readonly quickPermille: number;
};

export type SideThinkingTimes = ThinkingTimes & {
  readonly side: MultiplayerSide;
};

function quantile(sorted: readonly number[], share: number): number {
  const at = (sorted.length - 1) * share;
  const low = present(sorted[Math.floor(at)], 'the lower neighbour');
  const high = present(sorted[Math.ceil(at)], 'the upper neighbour');
  return low + (high - low) * (at - Math.floor(at));
}

export function thinkingTimesOf(
  spentMs: readonly number[]
): ThinkingTimes | null {
  if (spentMs.length < FEWEST_TURNS) return null;
  const sorted = [...spentMs].sort((a, b) => a - b);
  assert.nonNegative(
    present(sorted[0], 'the shortest turn'),
    'a turn never takes less than no time'
  );
  const lower = quantile(sorted, 0.25);
  const upper = quantile(sorted, 0.75);
  const both = upper + lower;
  const quick = sorted.filter((ms) => ms <= QUICK_MS).length;
  assert.positive(sorted.length, 'a share of the turns needs turns');
  return {
    turns: sorted.length,
    medianMs: Math.round(quantile(sorted, 0.5)),
    spreadPermille:
      both === 0 ? 0 : Math.round((1_000 * (upper - lower)) / both),
    quickPermille: Math.round((1_000 * quick) / sorted.length),
  };
}

type RatedGame = Pick<
  MultiplayerGame,
  | 'outcome'
  | 'stakes'
  | 'seat_changes'
  | 'time_control'
  | 'revision'
  | 'white_id'
  | 'black_id'
  | 'red_id'
  | 'blue_id'
>;

function measuresThinkingTimes(game: RatedGame): boolean {
  const control = timeControlOf(game.time_control);
  return (
    isFinished(game.outcome) &&
    stakesOf(game) === 'rated' &&
    (game.seat_changes ?? 0) === 0 &&
    control !== null &&
    control.daysPerMove === 0
  );
}

export function thinkingTimesBySide(
  game: RatedGame,
  turnTimes: string | null | undefined
): readonly SideThinkingTimes[] {
  if (!measuresThinkingTimes(game)) return [];
  const turns = decodeTurnTimes(turnTimes, game.revision);
  if (turns === undefined) return [];
  const sides = multiplayerSides(game);
  const lowClockMs = Math.max(
    LOW_CLOCK_MS,
    startingMs(game.time_control) * LOW_CLOCK_SHARE
  );
  const measured = turns
    .slice(OPENING_ROUNDS * sides.length)
    .filter((turn) => turn !== null)
    .filter((turn) => turn.spentMs + turn.remainingMs >= lowClockMs);
  return sides.flatMap((side) => {
    const times = thinkingTimesOf(
      measured.filter((turn) => turn.side === side).map((turn) => turn.spentMs)
    );
    return times === null ? [] : [{ side, ...times }];
  });
}

async function storedTurnTimes(
  tx: SqlTx,
  gameId: string
): Promise<string | null> {
  const rows = await tx.query(sql<{ readonly turn_times: string | null }>`
    SELECT turn_times FROM chess_multiplayer_games WHERE id = ${gameId}`);
  return rows[0]?.turn_times ?? null;
}

export async function recordThinkingTimes(
  tx: SqlTx,
  game: MultiplayerGame,
  nowMs: number
): Promise<void> {
  if (!measuresThinkingTimes(game)) return;
  const turnTimes = game.turn_times ?? (await storedTurnTimes(tx, game.id));
  const measured = thinkingTimesBySide(game, turnTimes);
  if (measured.length === 0) return;
  const now = new Date(nowMs).toISOString();
  await tx.run(sql`INSERT INTO chess_multiplayer_thinking_times
    (id, game_id, owner_id, side, turns, median_ms, spread_permille, quick_permille, created_at, updated_at)
    VALUES ${join(
      measured.map(
        (times) =>
          sql`(${`${game.id}:${times.side}`}, ${game.id}, ${multiplayerOwner(game, times.side)}, ${times.side},
            ${times.turns}, ${times.medianMs}, ${times.spreadPermille}, ${times.quickPermille}, ${now}, ${now})`
      )
    )}
    ON CONFLICT (game_id, side) DO NOTHING`);
}
