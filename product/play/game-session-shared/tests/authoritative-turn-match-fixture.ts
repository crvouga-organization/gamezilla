import { expect } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { matchmakingSchema } from '@platform/matchmaking-sql-shared/tables';
import type { Message } from '@platform/message-shared/message';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import { InMemoryClientStorage } from '@platform/room-adapter-memory-shared/client-storage';
import { LoopbackRoomTransport } from '@platform/room-adapter-memory-shared/loopback-transport';
import { InMemoryRoomStorage } from '@platform/room-adapter-memory-shared/room-storage';
import { RoomClient } from '@platform/room-client/room-client';
import { RoomServer } from '@platform/room-server/room-server';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import { ROOM_SERVICE_IDENTITY } from '@platform/room-shared/service-identity';
import type { RoomState } from '@platform/room-shared/types';
import {
  parseServerToClientWire,
  ROOM_WIRE_KIND,
  type ServerToClientWire,
  WIRE_VERSION,
} from '@platform/room-shared/wire';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import {
  createTurnGames,
  type GameRules,
  type TurnGames,
} from '@platform/turn-game-shared/game-rules';
import { CLIENT_CONFIG_TABLES } from '@product/app-config-shared/tables';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { createMultiplayerGame } from '@product/game-matchmaking-shared/game-creation';
import { MultiplayerGameRepository } from '@product/game-matchmaking-shared/game-repository';
import {
  MultiplayerGameChanged,
  matchRoomTopic,
} from '@product/game-matchmaking-shared/match-room';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import {
  defineGame,
  type TurnGameDefinition,
} from '@product/game-session-shared/game-definition';
import { simulationMatchRoom } from '@product/game-session-shared/simulation-match-definition';
import { createMatchRoomModule } from '@product/game-session-shared/simulation-match-input';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { createSpaceRoomAuthorizer } from '@product/spaces-shared/space-room-authorize';
import { SPACES_TABLES } from '@product/spaces-shared/tables';

export type MatchServer = RoomServer<RoomState, Message, Message, string>;

export const PGN_HEADER = '[Event "?"]\n[Result "*"]\n\n';
const FOOLS_MATE = [
  { uci: 'f2f3', san: '1. f3', winner: null, reason: null },
  { uci: 'e7e5', san: 'e5', winner: null, reason: null },
  { uci: 'g2g4', san: '2. g4', winner: null, reason: null },
  { uci: 'd8h4', san: 'Qh4#', winner: 'black' as const, reason: 'checkmate' },
] as const;

const miniChessRules: GameRules = {
  id: 'mini-chess',
  recognizes: (fen) => /^mc:[0-4]$/.test(fen),
  initial: () => 'mc:0',
  play(position, action, history) {
    const ply = Number(position.slice(3));
    const expected = FOOLS_MATE[ply];
    if (expected === undefined || expected.uci !== action) return null;
    const nextHistory =
      history === ''
        ? `${PGN_HEADER}${expected.san} *`
        : `${history.slice(0, -1)}${expected.san} *`;
    return {
      position: `mc:${ply + 1}`,
      history: nextHistory,
      turn: ply % 2 === 0 ? 'black' : 'white',
      label: expected.san,
      winner: expected.winner,
      reason: expected.reason,
    };
  },
  replay: (_actions, ply) => `mc:${ply}`,
  legal: (position) => {
    const next = FOOLS_MATE[Number(position.slice(3))];
    return next === undefined ? [] : [next.uci];
  },
  canWin: () => true,
  moves: () => [],
};

const connectFourCompactRules: GameRules = {
  id: 'mini-c4',
  recognizes: (fen) => /^c4:[0-4]$/.test(fen),
  initial: () => 'c4:0',
  play(position, action, history) {
    const ply = Number(position.slice(3));
    if (!/^[1-7]$/.test(action) || ply >= 4) return null;
    return {
      position: `c4:${ply + 1}`,
      history: `${history}${action}`,
      turn: ply % 2 === 0 ? 'black' : 'white',
      label: action,
      winner: ply === 3 ? 'black' : null,
      reason: ply === 3 ? 'connect four' : null,
    };
  },
  replay: (_actions, ply) => `c4:${ply}`,
  legal: (position) => (position === 'c4:4' ? [] : ['4', '3']),
  canWin: () => true,
  moves: () => [],
};

const THREE_SEATS = ['white', 'black', 'red'] as const;

const sharedWinRules: GameRules = {
  id: 'mini-shared',
  sides: THREE_SEATS,
  recognizes: (fen) => /^ms:[0-3]$/.test(fen),
  initial: () => 'ms:0',
  play(position, action, history) {
    const ply = Number(position.slice(3));
    if (action !== 'step' || ply >= THREE_SEATS.length) return null;
    const last = ply === THREE_SEATS.length - 1;
    return {
      position: `ms:${ply + 1}`,
      history: `${history}s`,
      turn: THREE_SEATS[ply + 1] ?? 'white',
      label: 'Step',
      winner: last ? ['white', 'black'] : null,
      reason: last ? 'level on points' : null,
    };
  },
  replay: (_actions, ply) => `ms:${ply}`,
  legal: (position) => (position === 'ms:3' ? [] : ['step']),
  canWin: () => true,
  moves: () => [],
};

function makeTurnDefinition(rules: GameRules): TurnGameDefinition {
  return defineGame({
    rules,
    turnAutomation: {
      choose: (position) => rules.legal(position)[0] ?? null,
      perform: async () => undefined,
    },
    capabilities: {
      'vs-human': {},
      'vs-bot': {
        bots: {
          difficulties: [],
          choose: (position) => rules.legal(position)[0] ?? null,
        },
      },
      matchmaking: {
        namespace: `${rules.id}/`,
        notice: {
          side: (side) => side,
          ending: () => undefined,
          timeoutDraw: () => 'drawn on time',
        },
      },
      history: { record: () => '' },
    },
  });
}

export const MINI_CHESS = makeTurnDefinition(miniChessRules);
export const MINI_SHARED = makeTurnDefinition(sharedWinRules);
export const MINI_C4 = makeTurnDefinition(connectFourCompactRules);

async function openMatchSql(rules: TurnGames, gameId: string, control: string) {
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
  for (const person of ['alice', 'bob', 'carol']) {
    await db.run(sql`INSERT INTO spaces
      (id, title, host_id, host_member_id, host_account_id, visibility, created_at, updated_at, deleted_at)
      VALUES (${`${person}-space`}, ${person}, ${person}, ${person}, ${person}, ${'private'},
        ${'1970-01-01T00:00:00.000Z'}, ${'1970-01-01T00:00:00.000Z'}, ${null})`);
  }
  let seq = 0;
  const createId = () => `id-${++seq}`;
  await createMultiplayerGame(
    db,
    {
      id: gameId,
      whiteId: 'alice',
      blackId: 'bob',
      ...(rules.forControl(control).sides?.includes('red')
        ? { redId: 'carol' }
        : {}),
      rematchOf: null,
      timeControl: control,
      stakes: 'rated',
      nowMs: 1_000,
      createId,
    },
    rules
  );
  return { db, createId };
}

function createRoomService(getServer: () => MatchServer): RoomServicePort {
  return {
    read: () => getServer().readCommittedState(),
    send: (_topic, id, payload, options) =>
      getServer().injectServiceCommand({
        id,
        payload,
        identity: ROOM_SERVICE_IDENTITY,
        ...options,
      }),
    setAvailability: (_topic, available) =>
      getServer().setAvailability(available),
    hasAuthority: async () => getServer().hasAuthority(),
    disconnect: async (_topic, identity) =>
      getServer().disconnectActor(identity),
    sendAndDisconnect: async (_topic, id, payload, identity) => {
      const receipt = await getServer().injectServiceCommand({
        id,
        payload,
        identity: ROOM_SERVICE_IDENTITY,
      });
      getServer().disconnectActor(identity);
      return receipt;
    },
    eraseIdentity: async (_topic, identity, replacement) =>
      getServer().eraseIdentity({ identity, replacement }),
  };
}

export async function sendRawWireCommand(
  server: MatchServer,
  args: {
    readonly identity: string;
    readonly grants: readonly string[];
    readonly id: string;
    readonly ts: number;
    readonly payload: Message;
  }
): Promise<ServerToClientWire[]> {
  const received: ServerToClientWire[] = [];
  const peer = server.attach({
    id: `wire:${args.identity}:${args.id}`,
    actor: { id: args.identity, clientId: args.identity },
    grants: args.grants,
    send: (raw) => {
      const parsed = parseServerToClientWire(raw);
      if (parsed !== null) received.push(parsed);
    },
  });
  await peer.receive({
    v: WIRE_VERSION,
    kind: ROOM_WIRE_KIND.command,
    id: args.id,
    ts: args.ts,
    payload: args.payload,
  });
  peer.close();
  return received;
}

function createConnector(args: {
  readonly topic: string;
  readonly rules: TurnGames;
  readonly time: ReturnType<typeof createHarnessClock>;
  readonly createId: () => string;
  readonly getServer: () => MatchServer;
}) {
  const clients: RoomClient<RoomState, Message, Message, string>[] = [];
  const connect = async (
    identity: string,
    grants: readonly string[] = [
      PERMISSION.gameMultiplayerPlay,
      PERMISSION.gameMultiplayerWatch,
    ],
    device: string = identity
  ) => {
    const transport = new LoopbackRoomTransport({
      server: args.getServer(),
      connectionId: device,
      identity,
      clientId: device,
      grants: [...grants],
    });
    const client = await RoomClient.open({
      topic: args.topic,
      module: createMatchRoomModule(args.rules),
      identity,
      storage: new InMemoryClientStorage(),
      transport,
      ...args.time,
      createId: args.createId,
    });
    await client.whenReady();
    clients.push(client);
    return { client, transport };
  };
  const closeAll = () => {
    for (const client of clients) client.close();
  };
  return { connect, closeAll };
}

function buildMutationEnv(args: {
  readonly getServer: () => MatchServer;
  readonly rules: TurnGames;
  readonly time: ReturnType<typeof createHarnessClock>;
  readonly createId: () => string;
}): MutationEnv {
  return {
    rooms: createRoomService(args.getServer),
    turnGames: args.rules,
    actorId: 'alice',
    deviceId: 'dev',
    accountId: 'alice',
    isAnon: false,
    now: () => new Date(args.time.clock.now()),
    serverNow: () => new Date(args.time.clock.now()),
    createId: args.createId,
  };
}

async function seedAuthoritativeServer(args: {
  readonly server: MatchServer;
  readonly db: SqlClientImplBunSqlite;
  readonly gameId: string;
}) {
  const seeded = present(
    await new MultiplayerGameRepository(args.db).byId(args.gameId),
    'seeded game'
  );
  const receipt = await args.server.injectServiceCommand({
    id: `seed:${args.gameId}`,
    identity: ROOM_SERVICE_IDENTITY,
    payload: MultiplayerGameChanged(seeded),
  });
  expect(receipt.ok).toBe(true);
  return seeded;
}

export async function createAuthoritativeFixture(
  definition: TurnGameDefinition,
  gameId: string,
  readRoom?: (topic: string) => Promise<RoomState>
) {
  const rules = createTurnGames([definition.registration]);
  const { db, createId } = await openMatchSql(
    rules,
    gameId,
    `${definition.id}/5+0`
  );
  const storage = new InMemoryRoomStorage();
  const time = createHarnessClock();
  time.clock.advance(1_000);
  const topic = matchRoomTopic(gameId);
  const authorize = createSpaceRoomAuthorizer([definition]);
  const startServer = async (): Promise<MatchServer> => {
    const next = new RoomServer<RoomState, Message, Message, string>({
      topic,
      module: simulationMatchRoom(rules),
      storage,
      ...time,
      authorize,
      ...(readRoom === undefined ? {} : { readRoom }),
    });
    await next.ready;
    return next;
  };
  let server = await startServer();
  const seeded = await seedAuthoritativeServer({ server, db, gameId });
  const getServer = () => server;
  const connector = createConnector({
    topic,
    rules,
    time,
    createId,
    getServer,
  });
  const env = buildMutationEnv({ getServer, rules, time, createId });
  return {
    db,
    env,
    storage,
    topic,
    time,
    seeded,
    connect: connector.connect,
    server: getServer,
    coldRestart: async () => {
      server.dispose();
      server = await startServer();
      return server;
    },
    dispose: async () => {
      connector.closeAll();
      server.dispose();
      await db.disconnect();
    },
  };
}
