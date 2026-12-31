import { defineTable } from '@platform/db-schema-shared/define-table';
import {
  matchmakingActivePartitions,
  matchmakingOwners,
  matchmakingRequests,
  matchmakingWaiting,
} from '@platform/matchmaking-sql-shared/tables';
import sql from '@platform/sql-shared/sql';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import { findOpponentMutation } from '@product/game-matchmaking-shared/find-opponent-mutation';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { CASE_NOW_MS } from '@product/permissions-shared/people';
import {
  mutationEnvFor,
  openConformanceDb,
} from '@product/permissions-shared/world';
import { PROFILE_TABLES } from '@product/profile-shared/tables';
import { spaceUserEntityId } from '@product/space-membership-shared/participation-ids';
import { SPACES_TABLES } from '@product/spaces-shared/tables';
import { MULTISEAT_GAMES } from './multiseat-fixture';

export const billing = defineTable({
  domain: 'billing',
  name: 'billing_subscriptions',
  columns: {
    account_id: 'text',
    status: 'text',
    current_period_end: 'timestamp',
    cancel_at_period_end: 'boolean',
    confirmed_at: 'timestamp',
  },
});

export type FindLocalCase = {
  readonly presence: 'host' | 'guest' | 'absent';
  readonly waiting?: boolean;
  readonly unfinished?: boolean;
  readonly control?: string;
  readonly authoritativeWaiting?: boolean;
};

type ConformanceDb = Awaited<ReturnType<typeof openConformanceDb>>;

function findEnv(input: FindLocalCase) {
  const { serverNow, ...identity } = mutationEnvFor(
    'account without a subscription',
    CASE_NOW_MS
  );
  return {
    ...identity,
    turnGames: MULTISEAT_GAMES,
    ...(input.authoritativeWaiting ? { serverNow } : {}),
  };
}

type FindEnv = ReturnType<typeof findEnv>;

async function seedSpaceAndSearches(
  db: ConformanceDb,
  input: FindLocalCase,
  actorId: string
) {
  const host = input.presence === 'host' ? actorId : 'other-owner';
  await db.run(
    sql`INSERT INTO spaces (id, host_id, host_member_id) VALUES ('space', ${host}, ${host})`
  );
  if (input.presence === 'guest')
    await db.run(sql`INSERT INTO spaces_users (id, space_id, user_id, joined)
        VALUES (${spaceUserEntityId('space', actorId)}, 'space', ${actorId}, ${true})`);
  if (input.waiting)
    await db.run(sql`INSERT INTO chess_opponent_searches (id, owner_id, standing)
        VALUES ('waiting', ${actorId}, 'waiting')`);
  if (input.unfinished)
    await db.run(sql`INSERT INTO chess_multiplayer_games (id, white_id, black_id, outcome)
        VALUES ('unfinished', ${actorId}, 'opponent', 'ongoing')`);
}

async function seedAuthoritativeWaiting(
  db: ConformanceDb,
  input: FindLocalCase,
  actorId: string
) {
  if (!input.authoritativeWaiting) return;
  await db.run(sql`INSERT INTO matchmaking_owners (id, current_id, available)
        VALUES (${actorId}, 'accepted-search', ${true})`);
  await db.run(sql`INSERT INTO matchmaking_waiting (id, owner_id)
        VALUES ('accepted-search', ${actorId})`);
}

async function runFind(
  db: ConformanceDb,
  env: FindEnv,
  input: FindLocalCase,
  statements: string[]
): Promise<string | null> {
  try {
    await db.transaction(async (tx) =>
      findOpponentMutation.run(
        {
          env,
          tx: {
            query: async (query) => {
              statements.push(query.sql);
              return tx.query(query);
            },
            run: async (query) => {
              statements.push(query.sql);
              return tx.run(query);
            },
          },
        },
        {
          spaceId: 'space',
          requestId: 'literal-find',
          timeControl: input.control ?? 'four-seat-reference/5+0',
        }
      )
    );
    return null;
  } catch (error) {
    if (!(error instanceof MutationError)) throw error;
    return error.code;
  }
}

export async function localFind(input: FindLocalCase) {
  const db = await openConformanceDb([
    ...MULTIPLAYER_TABLES,
    ...SPACES_TABLES,
    ...PROFILE_TABLES,
    billing,
    matchmakingActivePartitions,
    matchmakingOwners,
    matchmakingRequests,
    matchmakingWaiting,
  ]);
  try {
    const env = findEnv(input);
    const statements: string[] = [];
    await seedSpaceAndSearches(db, input, env.actorId);
    await seedAuthoritativeWaiting(db, input, env.actorId);
    const code = await runFind(db, env, input, statements);
    return { code, statements };
  } finally {
    await db.disconnect();
  }
}
