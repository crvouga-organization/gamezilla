import { assert } from '@platform/assert-shared/singleton';
import { lockOwners } from '@platform/matchmaking-sql-shared/owner-repository';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql, { join } from '@platform/sql-shared/sql';
import type { MultiplayerRating } from './multiplayer-rating';
import { NEW_MULTIPLAYER_RATING } from './multiplayer-rating';
import type { MultiplayerRatingPool } from './time-control';

type RatingRow = {
  readonly rating: number | null;
  readonly rating_deviation: number | null;
  readonly volatility_micros: number | null;
  readonly games: number | null;
};

function multiplayerRatingId(
  ownerId: string,
  speed: MultiplayerRatingPool
): string {
  return JSON.stringify([ownerId, speed]);
}

export async function searchRating(
  tx: SqlTx,
  args: {
    readonly ownerId: string;
    readonly ratingPool: MultiplayerRatingPool;
  }
): Promise<number> {
  const [player] = await tx.query(sql<{ rating: number }>`
    SELECT rating FROM chess_multiplayer_ratings
    WHERE owner_id = ${args.ownerId} AND speed = ${args.ratingPool}
      AND deleted_at IS NULL LIMIT 1
  `);
  return Number(player?.rating ?? NEW_MULTIPLAYER_RATING.rating);
}

export class MultiplayerRatingRepository {
  constructor(private readonly tx: SqlTx) {}

  async readMany(
    ownerIds: readonly string[],
    speed: MultiplayerRatingPool
  ): Promise<ReadonlyMap<string, MultiplayerRating>> {
    const owners: readonly string[] = [...new Set(ownerIds)];
    if (owners.length === 0) return new Map();
    const rows = await this.tx.query(sql<
      RatingRow & { owner_id: string }
    >`SELECT owner_id,
      rating, rating_deviation, volatility_micros, games FROM chess_multiplayer_ratings
      WHERE owner_id IN (${join(owners)}) AND speed = ${speed} AND deleted_at IS NULL`);
    const byOwner = new Map(rows.map((row) => [row.owner_id, row]));
    return new Map(
      owners.map((ownerId) => [ownerId, ratingOf(byOwner.get(ownerId))])
    );
  }

  async readManyForUpdate(
    ownerIds: readonly string[],
    speed: MultiplayerRatingPool,
    nowMs: number
  ): Promise<ReadonlyMap<string, MultiplayerRating>> {
    const owners: readonly string[] = [...new Set(ownerIds)].sort();
    if (owners.length === 0) return new Map();
    if (!hasPostgresRatingLocking(this.tx)) return this.readMany(owners, speed);
    const sorted = owners
      .map((ownerId) => ({ ownerId, id: multiplayerRatingId(ownerId, speed) }))
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const ids = sorted.map((entry) => entry.id);
    let rows = await lockRatingRowsForUpdate<RatingRow & { owner_id: string }>(
      this.tx,
      ids
    );
    if (rows.length < sorted.length) {
      const found = new Set(rows.map((row) => row.owner_id));
      const missing = sorted.filter((entry) => !found.has(entry.ownerId));
      if (missing.length > 0) {
        await insertMissingRatings(this.tx, missing, speed, nowMs);
        rows = await lockRatingRowsForUpdate<RatingRow & { owner_id: string }>(
          this.tx,
          ids
        );
      }
    }
    const byOwner = new Map(rows.map((row) => [row.owner_id, row]));
    return new Map(
      owners.map((ownerId) => [ownerId, ratingOf(byOwner.get(ownerId))])
    );
  }

  async read(
    ownerId: string,
    speed: MultiplayerRatingPool
  ): Promise<MultiplayerRating> {
    return (
      (await this.readMany([ownerId], speed)).get(ownerId) ??
      NEW_MULTIPLAYER_RATING
    );
  }

  async write(
    ownerId: string,
    speed: MultiplayerRatingPool,
    rating: MultiplayerRating,
    nowMs: number
  ): Promise<void> {
    await this.writeMany([{ ownerId, speed, rating }], nowMs);
  }

  async writeMany(
    entries: readonly {
      readonly ownerId: string;
      readonly speed: MultiplayerRatingPool;
      readonly rating: MultiplayerRating;
    }[],
    nowMs: number
  ): Promise<void> {
    if (entries.length === 0) return;
    const iso = new Date(nowMs).toISOString();
    const sorted = entries
      .map((e) => ({ ...e, id: multiplayerRatingId(e.ownerId, e.speed) }))
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    await this.tx.run(sql`INSERT INTO chess_multiplayer_ratings
      (id,owner_id,speed,rating,rating_deviation,volatility_micros,games,created_at,updated_at,deleted_at)
      VALUES ${join(
        sorted.map(
          (e) =>
            sql`(${e.id},${e.ownerId},${e.speed},${e.rating.rating},${e.rating.ratingDeviation},${e.rating.volatilityMicros},${e.rating.games},${iso},${iso},${null})`
        )
      )}
      ON CONFLICT (id) DO UPDATE SET rating=excluded.rating,rating_deviation=excluded.rating_deviation,volatility_micros=excluded.volatility_micros,games=excluded.games,updated_at=excluded.updated_at,deleted_at=excluded.deleted_at`);
  }

  async countCasualMany(
    ownerIds: readonly string[],
    speed: MultiplayerRatingPool,
    nowMs: number
  ): Promise<void> {
    const owners: readonly string[] = [...new Set(ownerIds)];
    if (owners.length === 0) return;
    const iso = new Date(nowMs).toISOString();
    const start = NEW_MULTIPLAYER_RATING;
    const sorted = owners
      .map((ownerId) => ({ ownerId, id: multiplayerRatingId(ownerId, speed) }))
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    await this.tx.run(sql`INSERT INTO chess_multiplayer_ratings
      (id, owner_id, speed, rating, rating_deviation, volatility_micros, games, casual_games, created_at, updated_at, deleted_at)
      VALUES ${join(
        sorted.map(
          (entry) =>
            sql`(${entry.id}, ${entry.ownerId}, ${speed}, ${start.rating},
              ${start.ratingDeviation}, ${start.volatilityMicros}, ${start.games}, ${1}, ${iso}, ${iso}, ${null})`
        )
      )}
      ON CONFLICT (id) DO UPDATE SET casual_games = COALESCE(chess_multiplayer_ratings.casual_games, 0) + 1,
        updated_at = excluded.updated_at`);
  }

  async countCasual(
    ownerId: string,
    speed: MultiplayerRatingPool,
    nowMs: number
  ): Promise<void> {
    await this.countCasualMany([ownerId], speed, nowMs);
  }
}

function hasPostgresRatingLocking(tx: SqlTx): boolean {
  return 'dbScope' in tx && tx.dbScope !== undefined;
}

function insertMissingRatings(
  tx: SqlTx,
  missing: readonly { readonly ownerId: string; readonly id: string }[],
  speed: MultiplayerRatingPool,
  nowMs: number
) {
  const iso = new Date(nowMs).toISOString();
  const start = NEW_MULTIPLAYER_RATING;
  return tx.run(sql`INSERT INTO chess_multiplayer_ratings
    (id, owner_id, speed, rating, rating_deviation, volatility_micros, games, created_at, updated_at, deleted_at)
    VALUES ${join(
      missing.map(
        (e) =>
          sql`(${e.id}, ${e.ownerId}, ${speed}, ${start.rating}, ${start.ratingDeviation}, ${start.volatilityMicros}, ${start.games}, ${iso}, ${iso}, ${null})`
      )
    )}
    ON CONFLICT (id) DO NOTHING`);
}

function lockRatingRowsForUpdate<T extends Record<string, unknown>>(
  tx: SqlTx,
  ids: readonly string[]
): Promise<T[]> {
  return tx.query(sql<T>`SELECT owner_id,
    rating, rating_deviation, volatility_micros, games
    FROM chess_multiplayer_ratings
    WHERE id IN (${join(ids)}) AND deleted_at IS NULL
    ORDER BY owner_id
    FOR UPDATE`);
}

function ratingOf(row: RatingRow | undefined): MultiplayerRating {
  if (row === undefined) return NEW_MULTIPLAYER_RATING;
  return {
    rating: Number(row.rating ?? NEW_MULTIPLAYER_RATING.rating),
    ratingDeviation: Number(
      row.rating_deviation ?? NEW_MULTIPLAYER_RATING.ratingDeviation
    ),
    volatilityMicros: Number(
      row.volatility_micros ?? NEW_MULTIPLAYER_RATING.volatilityMicros
    ),
    games: Number(row.games ?? 0),
  };
}

function parseRows(raw: unknown): readonly Record<string, unknown>[] {
  if (raw === null || raw === undefined) return [];
  const parsed: unknown = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!Array.isArray(parsed)) return [];
  return parsed.map((row: unknown) => {
    assert.record(row, 'a locked row must be an object');
    return row;
  });
}

function lockedOwnerId(row: Record<string, unknown>): string {
  const id = row['id'];
  assert.string(id, 'a locked owner must have an id');
  return id;
}

function countOrNull(value: unknown, label: string): number | null {
  if (value === null || value === undefined) return null;
  assert.ok(
    typeof value === 'number' || typeof value === 'string',
    `${label} must be a number`
  );
  return Number(value);
}

function lockedRatingRow(
  row: Record<string, unknown>
): RatingRow & { readonly owner_id: string } {
  const ownerId = row['owner_id'];
  assert.string(ownerId, 'a locked rating must have an owner');
  return {
    owner_id: ownerId,
    rating: countOrNull(row['rating'], 'rating'),
    rating_deviation: countOrNull(row['rating_deviation'], 'rating_deviation'),
    volatility_micros: countOrNull(
      row['volatility_micros'],
      'volatility_micros'
    ),
    games: countOrNull(row['games'], 'games'),
  };
}

function readLockedOwnersAndRatings(
  tx: SqlTx,
  owners: readonly string[],
  ratingIds: readonly string[]
) {
  return tx
    .query(sql<{
      readonly owners: unknown;
      readonly ratings: unknown;
    }>`
    WITH locked_owners AS MATERIALIZED (
      SELECT id FROM matchmaking_owners
      WHERE id IN (${join(owners)})
      ORDER BY id
      FOR UPDATE
    ), locked_ratings AS MATERIALIZED (
      SELECT owner_id, rating, rating_deviation, volatility_micros, games
      FROM chess_multiplayer_ratings
      WHERE id IN (${join(ratingIds)}) AND deleted_at IS NULL
      ORDER BY owner_id
      FOR UPDATE
    )
    SELECT
      (SELECT json_agg(_o) FROM locked_owners AS _o) AS owners,
      (SELECT json_agg(_r) FROM locked_ratings AS _r) AS ratings`)
    .then(([combined]) => combined);
}

export async function lockOwnersAndRatingsForUpdate(
  tx: SqlTx,
  ownerIds: readonly string[],
  speed: MultiplayerRatingPool,
  nowMs: number
): Promise<{
  readonly insertedOwner: boolean;
  readonly ratings: ReadonlyMap<string, MultiplayerRating>;
}> {
  const owners: readonly string[] = [...new Set(ownerIds)].sort();
  if (owners.length === 0) return { insertedOwner: false, ratings: new Map() };
  const iso = new Date(nowMs).toISOString();
  if (!hasPostgresRatingLocking(tx)) {
    const insertedOwner = await lockOwners(tx, owners, iso);
    const ratings = await new MultiplayerRatingRepository(tx).readMany(
      owners,
      speed
    );
    return { insertedOwner, ratings };
  }
  const sorted = owners
    .map((ownerId) => ({ ownerId, id: multiplayerRatingId(ownerId, speed) }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const ratingIds = sorted.map((entry) => entry.id);
  const combined = await readLockedOwnersAndRatings(tx, owners, ratingIds);
  const foundOwners = new Set(parseRows(combined?.owners).map(lockedOwnerId));
  const insertedOwner =
    foundOwners.size < owners.length
      ? await lockOwners(tx, owners, iso)
      : false;
  let rows = parseRows(combined?.ratings).map(lockedRatingRow);
  if (rows.length < sorted.length) {
    const foundRatings = new Set(rows.map((r) => r.owner_id));
    const missing = sorted.filter((entry) => !foundRatings.has(entry.ownerId));
    if (missing.length > 0) {
      await insertMissingRatings(tx, missing, speed, nowMs);
      rows = await lockRatingRowsForUpdate<RatingRow & { owner_id: string }>(
        tx,
        ratingIds
      );
    }
  }
  const byOwner = new Map(rows.map((row) => [row.owner_id, row]));
  return {
    insertedOwner,
    ratings: new Map(
      owners.map((ownerId) => [ownerId, ratingOf(byOwner.get(ownerId))])
    ),
  };
}
