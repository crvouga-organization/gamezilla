import { defineTable } from '@platform/db-schema-shared/define-table';
import {
  matchmakingActivePartitions,
  matchmakingMatched,
  matchmakingOwners,
  matchmakingRequests,
  matchmakingWaiting,
} from '@platform/matchmaking-sql-shared/tables';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import { ROOM_ERROR_TYPE } from '@platform/room-shared/types';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import type { ReplicatedMutationInput } from '@platform/sync-engine-shared/mutations-types';
import { authUsers } from '@product/auth-shared/tables';
import { FRIENDS_TABLES } from '@product/friends-shared/tables';
import {
  DecideMultiplayerGame,
  MATCH_NOT_IN_ROOM,
} from '@product/game-matchmaking-shared/match-intent';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { CASE_NOW_MS } from '@product/permissions-shared/people';
import {
  mutationEnvFor,
  openConformanceDb,
} from '@product/permissions-shared/world';
import { PROFILE_TABLES } from '@product/profile-shared/tables';
import {
  type SpaceDeviceControl,
  SpaceDeviceControlAttr,
} from '@product/spaces-shared/space-device-control';
import { SPACES_TABLES } from '@product/spaces-shared/tables';
import { MULTISEAT_GAMES, multiseatGame } from './multiseat-fixture';
import { seedMultiplayerGame } from './seed-multiplayer-game';

const billing = defineTable({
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

export const OLD_CONTROL = { clientId: 'phone', token: 'first' };
export const CURRENT_CONTROL = { clientId: 'tablet', token: 'transfer' };

async function readGame(db: SqlClient) {
  const rows = await db.query(
    sql<{
      revision: number;
      outcome: string;
      rematch_offer_by: string | null;
    }>`SELECT revision, outcome, rematch_offer_by FROM chess_multiplayer_games WHERE id = 'four-people'`
  );
  return rows[0];
}

const sendEmptyRoom: RoomServicePort['send'] = async (_topic, _id, payload) =>
  DecideMultiplayerGame.is(payload)
    ? {
        ok: false,
        error: {
          type: ROOM_ERROR_TYPE.conflict,
          code: MATCH_NOT_IN_ROOM,
          reason: 'this game is unavailable',
        },
      }
    : { ok: true, state: {} };

export async function deviceControlFixture() {
  const db = await openConformanceDb([
    ...MULTIPLAYER_TABLES,
    ...SPACES_TABLES,
    ...FRIENDS_TABLES,
    ...PROFILE_TABLES,
    billing,
    authUsers,
    matchmakingActivePartitions,
    matchmakingMatched,
    matchmakingOwners,
    matchmakingRequests,
    matchmakingWaiting,
  ]);
  const identity = mutationEnvFor(
    'account without a subscription',
    CASE_NOW_MS
  );
  let control: SpaceDeviceControl = OLD_CONTROL;
  const reads: string[] = [];
  const rooms: RoomServicePort = {
    read: async (topic) => {
      reads.push(topic);
      return SpaceDeviceControlAttr.controls({ [identity.actorId]: control });
    },
    send: sendEmptyRoom,
    hasAuthority: async () => false,
    setAvailability: async () => {},
    disconnect: async () => {},
    sendAndDisconnect: async () => ({ ok: true, state: {} }),
    eraseIdentity: async () => {},
  };
  const env = { ...identity, turnGames: MULTISEAT_GAMES, rooms };
  await reconcileOutbox(db);
  await db.run(sql`INSERT INTO spaces (id, host_id, host_member_id)
    VALUES ('own-space', ${env.actorId}, ${env.actorId}),
      ('other-space', 'bob', 'bob')`);
  await seedMultiplayerGame(
    db,
    multiseatGame({
      white_id: env.actorId,
      turn: env.actorId,
      clock_at_ms: CASE_NOW_MS,
    })
  );
  await db.run(sql`INSERT INTO chess_multiplayer_players (id, owner_id, game_id)
    VALUES ('player', ${env.actorId}, 'four-people')`);
  return {
    db,
    env,
    reads,
    transfer: (next = CURRENT_CONTROL) => {
      control = next;
    },
    run: <A>(mutation: ReplicatedMutationInput<A>, args: A) =>
      db.transaction((tx) => mutation.run({ tx, env }, args)),
    game: () => readGame(db),
  };
}
