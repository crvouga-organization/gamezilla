import { assert } from '@platform/assert-shared/singleton';
import sql, { bulk } from '@platform/sql-shared/sql';
import type { MutationCtx } from '@platform/sync-engine-shared/mutations-types';
import type { JsonValue } from '@platform/test-runtime-shared/json';
import { DECLARED_SCHEMAS } from '@product/app-shell-server/reconcile-declared-schemas';
import { serverDatabases } from '@product/command-server-harness/server-database';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import { MultiplayerRatingRepository } from '@product/game-matchmaking-shared/rating-repository';
import type { MultiplayerRatingPool } from '@product/game-matchmaking-shared/time-control';
import { hydrateSettledGamePgn } from '@product/match-history-shared/match-history-archive';
import { CHOICES } from './choices';
import { PEOPLE, spaceOf } from './people';
import type { Secrets } from './rulings';
import { NO_SECRETS } from './rulings';

type Projection = Search & {
  readonly person: string;
  readonly standing: string;
  readonly match: string | null;
};

type Search = {
  readonly id: string;
  readonly choice: string;
  readonly sinceMs: number;
  readonly expires: number;
  readonly space: string;
};

export type Rating = {
  readonly rating: number;
  readonly games: number;
};

export type Notice = {
  readonly person: string;
  readonly kind: 'turn' | 'result';
  readonly game: string;
  readonly shown: boolean;
  readonly unread: boolean;
  readonly says: string;
};

export type Facts = {
  readonly games: ReadonlyMap<string, MultiplayerGame>;
  readonly secrets: ReadonlyMap<string, string>;
  readonly projections: ReadonlyMap<string, Projection>;
  readonly searches: ReadonlyMap<string, Search>;
  readonly playing: ReadonlyMap<string, string>;
  readonly ratings: ReadonlyMap<string, Rating>;
  readonly notices: ReadonlyMap<string, Notice>;
};

type NoticeRow = {
  readonly person: string;
  readonly type: string;
  readonly game: string;
  readonly active: JsonValue;
  readonly read_at: string | null;
  readonly dismissed_at: string | null;
  readonly payload: string;
};

const LONG_AGO = '2023-01-01T00:00:00.000Z';

export function ratingKey(person: string, pool: string): string {
  return `${person} at ${pool}`;
}

type Expert = {
  readonly person: string;
  readonly pool: MultiplayerRatingPool;
};

const EXPERIENCED = {
  rating: 1700,
  ratingDeviation: 100,
  volatilityMicros: 60_000,
  games: 20,
};

function expertsIn(
  pools: ReadonlyMap<MultiplayerRatingPool, number>
): readonly Expert[] {
  return [...pools].flatMap(([pool, seats]) => {
    const person = PEOPLE[seats];
    return person === undefined ? [] : [{ person, pool }];
  });
}

function seatsByPool(): ReadonlyMap<MultiplayerRatingPool, number> {
  const pools = new Map<MultiplayerRatingPool, number>();
  for (const { pool, seats } of CHOICES) {
    assert.ok(
      (pools.get(pool) ?? seats) === seats,
      'people of one rating pool play games with equally many seats'
    );
    pools.set(pool, seats);
  }
  return pools;
}

const EXPERTS = expertsIn(seatsByPool());

export const FIRST_FACTS: Facts = {
  games: new Map(),
  secrets: new Map(),
  projections: new Map(),
  searches: new Map(),
  playing: new Map(),
  ratings: new Map(
    EXPERTS.map(({ person, pool }) => [
      ratingKey(person, pool),
      { rating: EXPERIENCED.rating, games: EXPERIENCED.games },
    ])
  ),
  notices: new Map(),
};

export const MATCH_DATABASES = serverDatabases(DECLARED_SCHEMAS, async (db) => {
  await db.run(sql`
    INSERT INTO spaces
      (id, host_id, host_member_id, host_account_id, created_at, updated_at)
    VALUES ${bulk(
      PEOPLE.map((person) => [
        spaceOf(person),
        person,
        person,
        person,
        LONG_AGO,
        LONG_AGO,
      ])
    )}`);
  await db.run(sql`
    INSERT INTO profile (id, username, username_norm, created_at, updated_at)
    VALUES ${bulk(
      PEOPLE.map((person) => [person, person, person, LONG_AGO, LONG_AGO])
    )}`);
  await new MultiplayerRatingRepository(db).writeMany(
    EXPERTS.map(({ person, pool }) => ({
      ownerId: person,
      speed: pool,
      rating: EXPERIENCED,
    })),
    new Date(LONG_AGO).getTime()
  );
});

export function noticeKey(
  person: string,
  kind: Notice['kind'],
  game: string
): string {
  return `${kind} of ${game} for ${person}`;
}

const HIDDEN = 'hidden';

function secretKey(game: string, side: string): string {
  return `${side} of ${game}`;
}

export function secretsOf({ secrets }: Facts, game: string): Secrets {
  const white = secrets.get(secretKey(game, 'white'));
  const black = secrets.get(secretKey(game, 'black'));
  const hidden = secrets.get(secretKey(game, HIDDEN));
  if (hidden === undefined && white === undefined) return NO_SECRETS;
  return {
    hidden: hidden ?? null,
    setups:
      white === undefined || black === undefined ? null : { white, black },
  };
}

function noticeOf(row: NoticeRow): Notice {
  return {
    person: row.person,
    kind: row.type === 'multiplayer-turn' ? 'turn' : 'result',
    game: row.game,
    shown: Number(row.active) === 1 && row.dismissed_at === null,
    unread: row.read_at === null,
    says: String(row.payload),
  };
}

export async function readFacts(tx: MutationCtx['tx']): Promise<Facts> {
  const rows = await tx.query(sql<MultiplayerGame>`
    SELECT * FROM chess_multiplayer_games WHERE deleted_at IS NULL`);
  const games = await Promise.all(
    rows.map((game) => hydrateSettledGamePgn(tx, game))
  );
  const secrets = await tx.query(
    sql<{ game: string; side: string; secret: string }>`
    SELECT game_id AS game, side, setup AS secret
      FROM chess_multiplayer_setups WHERE deleted_at IS NULL
    UNION ALL
    SELECT game_id AS game, ${HIDDEN} AS side, hidden AS secret
      FROM chess_multiplayer_hidden WHERE deleted_at IS NULL`
  );
  const projections = await tx.query(sql<Projection>`
    SELECT owner_id AS person, search_id AS id, time_control AS choice,
           joined_at_ms AS "sinceMs", space_id AS space, lease_until_ms AS expires, standing, match_id AS "match"
      FROM chess_opponent_searches
     WHERE deleted_at IS NULL`);
  const playing = await tx.query(sql<{ person: string; game: string | null }>`
    SELECT owner_id AS person, game_id AS game
      FROM chess_multiplayer_players WHERE deleted_at IS NULL`);
  const ratings = await tx.query(
    sql<Rating & { readonly person: string; readonly pool: string }>`
    SELECT owner_id AS person, speed AS pool, rating, games
      FROM chess_multiplayer_ratings WHERE deleted_at IS NULL`
  );
  const notices = await tx.query(sql<NoticeRow>`
    SELECT user_id AS person, source_type AS type, source_id AS game,
           active, read_at, dismissed_at, payload
      FROM notifications WHERE source_type LIKE ${'multiplayer-%'}`);
  return {
    games: new Map(games.map((game) => [game.id, game])),
    secrets: new Map(
      secrets.map(({ game, side, secret }) => [secretKey(game, side), secret])
    ),
    projections: new Map(projections.map((row) => [row.person, row])),
    searches: new Map(
      projections
        .filter((row) => row.standing === 'waiting')
        .map(({ person, id, choice, sinceMs, space, expires }) => [
          person,
          { id, choice, sinceMs, space, expires },
        ])
    ),
    playing: new Map(playing.map(({ person, game }) => [person, game ?? ''])),
    ratings: new Map(
      ratings.map(({ person, pool, rating, games: rated }) => [
        ratingKey(person, pool),
        { rating, games: rated },
      ])
    ),
    notices: new Map(
      notices.map((row) => {
        const notice = noticeOf(row);
        return [noticeKey(notice.person, notice.kind, notice.game), notice];
      })
    ),
  };
}
