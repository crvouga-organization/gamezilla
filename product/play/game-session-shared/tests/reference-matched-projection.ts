import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { matchmakingSchema } from '@platform/matchmaking-sql-shared/tables';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import { ROOM_SERVICE_IDENTITY } from '@platform/room-shared/service-identity';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import { CLIENT_CONFIG_TABLES } from '@product/app-config-shared/tables';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { createMultiplayerGame } from '@product/game-matchmaking-shared/game-creation';
import { MultiplayerGameRepository } from '@product/game-matchmaking-shared/game-repository';
import { defaultMatchChoice } from '@product/game-matchmaking-shared/match-choice';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import type { GameRegistration } from '@product/game-session-shared/game-definition';
import { SPACES_TABLES } from '@product/spaces-shared/tables';
import { continuousRaceGame } from './reference-continuous-game';
import { liveSessionRoom } from './reference-live-session-room';

type ProjectionRig = Awaited<ReturnType<typeof liveSessionRoom>>;

function projectionRoomService(rig: ProjectionRig): RoomServicePort {
  return {
    read: () => rig.server.readCommittedState(),
    send: (_topic, id, payload) =>
      rig.server.injectServiceCommand({
        id,
        payload,
        identity: ROOM_SERVICE_IDENTITY,
      }),
    setAvailability: (_topic, available) =>
      rig.server.setAvailability(available),
    hasAuthority: async () => rig.server.hasAuthority(),
    disconnect: async (_topic, identity) =>
      rig.server.disconnectActor(identity),
    sendAndDisconnect: async (_topic, id, payload, identity) => {
      const receipt = await rig.server.injectServiceCommand({
        id,
        payload,
        identity: ROOM_SERVICE_IDENTITY,
      });
      rig.server.disconnectActor(identity);
      return receipt;
    },
    eraseIdentity: async (_topic, identity, replacement) =>
      rig.server.eraseIdentity({ identity, replacement }),
  };
}

function projectionEnv(
  rig: ProjectionRig,
  rooms: RoomServicePort,
  rules: ReturnType<typeof createTurnGames>,
  createId: () => string
): MutationEnv {
  return {
    rooms,
    turnGames: rules,
    actorId: 'alice',
    deviceId: 'phone',
    accountId: 'alice',
    isAnon: false,
    now: () => new Date(rig.clock.now()),
    serverNow: () => new Date(rig.clock.now()),
    createId,
  };
}

export async function matchedProjection(
  definition: GameRegistration = continuousRaceGame
) {
  const rig = await liveSessionRoom(false, definition, true);
  const db = SqlClientImplBunSqlite.openMemory();
  await db.connect();
  await reconcileSqliteSchema(
    db,
    registerTables([
      ...MULTIPLAYER_TABLES,
      ...SPACES_TABLES,
      ...CLIENT_CONFIG_TABLES,
      ...BILLING_TABLES,
    ])
  );
  await reconcileSqliteSchema(db, matchmakingSchema);
  await reconcileOutbox(db);
  await prepareParticipantSpaces(db);
  const rules = createTurnGames([definition.registration]);
  const matched = definition.capabilities.matchmaking;
  if (matched === undefined)
    throw new Error('the projection fixture needs matchmaking');
  const createId = projectionIds();
  await createMultiplayerGame(
    db,
    {
      id: 'race-1',
      whiteId: 'alice',
      blackId: 'bob',
      rematchOf: null,
      timeControl: defaultMatchChoice(matched),
      stakes: 'rated',
      nowMs: 0,
      createId,
    },
    rules
  );
  const rooms = projectionRoomService(rig);
  const env = projectionEnv(rig, rooms, rules, createId);
  return {
    rig,
    db,
    env,
    rules,
    rooms,
    createId,
    stored: () => new MultiplayerGameRepository(db).byId('race-1'),
    dispose: async () => {
      rig.dispose();
      await db.disconnect();
    },
  };
}

function projectionIds(): () => string {
  let issued = 0;
  return () => {
    issued += 1;
    return `projection-${issued}`;
  };
}

async function prepareParticipantSpaces(
  db: SqlClientImplBunSqlite
): Promise<void> {
  for (const person of ['alice', 'bob']) {
    await db.run(sql`INSERT INTO spaces
      (id, title, host_id, host_member_id, host_account_id, visibility, created_at, updated_at, deleted_at)
      VALUES (${`${person}-space`}, ${`${person}'s space`}, ${person}, ${person}, ${person}, ${'private'},
        ${'1970-01-01T00:00:00.000Z'}, ${'1970-01-01T00:00:00.000Z'}, ${null})`);
  }
}
