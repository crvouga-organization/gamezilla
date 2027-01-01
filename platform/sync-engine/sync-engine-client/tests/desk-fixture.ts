import {
  createHarnessClock,
  type HarnessClockBundle,
} from '@platform/clock-shared/harness-clock';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import { createLocalSyncEngine } from '@platform/sync-engine-client/create-local-sync-engine';
import { createMutationClient } from '@platform/sync-engine-client/create-mutation-client';
import { createControllableLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import type { Mutation } from '@platform/sync-engine-shared/mutations-types';
import type { ServerDemand } from '@platform/sync-engine-snapshots-client/server-demand';
import { createDeskLink } from './desk-link';
import {
  LISTS,
  type ListName,
  mutationRegistry,
  queryRegistry,
  schema,
  TABLES,
} from './desk-lists';
import { createOffice, createServer } from './desk-office';

export type DeskOptions = {
  readonly serverDemand?: ServerDemand;
  readonly answersLooks?: boolean;
  readonly lists?: readonly ListName[];
  readonly checksEveryMs?: number;
  readonly crowd?: { readonly returnWithinMs: number; readonly luck: number };
};

export type Desk = Awaited<ReturnType<typeof openDesk>>;

type DeskWorld = {
  readonly db: SqlClient;
  readonly time: HarnessClockBundle;
  readonly office: ReturnType<typeof createOffice>;
  readonly server: ReturnType<typeof createServer>;
  readonly createId: () => string;
};

export async function settle(): Promise<void> {
  for (let turn = 0; turn < 500; turn += 1) await Promise.resolve();
}

function idsFrom(first: number): () => string {
  let last = first;
  return () => `00000000-0000-4000-8000-${String(++last).padStart(12, '0')}`;
}

async function startEngine(world: DeskWorld, options: DeskOptions) {
  const { db, time, office, server, createId } = world;
  const env = {
    actorId: 'alice',
    deviceId: 'device',
    accountId: 'alice',
    isAnon: false,
    now: () => new Date(time.clock.now()),
    createId,
  };
  const { lifecycle, setForeground } = createControllableLifecycle({
    online: true,
  });
  const link = createDeskLink({
    numberOf: office.numberOf,
    answersLooks: options.answersLooks ?? true,
    returnWithinMs: options.crowd?.returnWithinMs ?? 0,
  });
  const engine = await createLocalSyncEngine({
    db,
    localSchema: { domainSchema: schema, cacheTableNames: [...TABLES] },
    mutationRegistry,
    queryRegistry,
    getMutationEnv: () => env,
    getClientId: () => 'device',
    sessionQueries: (options.lists ?? ['notes', 'cards', 'tags']).map(
      (name) => ({ name, params: {} })
    ),
    push: {
      queryRegistry,
      createPubSub: () => link.pubsub,
      getChannelsCtx: () => ({ actorId: 'alice' }),
      rowImageFanout: true,
    },
    postQueries: server.postQueries,
    postMutations: server.postMutations,
    isAuthRevoked: () => false,
    deleteDatabase: async () => undefined,
    now: time.clock.now,
    timers: time.timers,
    random: () => options.crowd?.luck ?? 0,
    createId,
    lifecycle,
    serverDemand: options.serverDemand,
    reconcileIntervalMs: options.checksEveryMs ?? 0,
  });
  return { engine, env, link, setForeground };
}

async function startApp(world: DeskWorld, options: DeskOptions) {
  const { engine, env, link, setForeground } = await startEngine(
    world,
    options
  );
  await engine.connect();
  await settle();
  const client = createMutationClient({
    db: engine.db,
    registry: mutationRegistry,
    env,
    ids: { clientId: 'device' },
    connectivity: { isOnline: () => true },
    createId: world.createId,
    onQueued: () => engine.wakeUploads(),
  });
  return { client, engine, link, setForeground };
}

async function openWorld(): Promise<DeskWorld> {
  const time = createHarnessClock({ startMs: 1_000 });
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  const office = createOffice(() => new Date(time.clock.now()).toISOString());
  return {
    db,
    time,
    office,
    server: createServer(office),
    createId: idsFrom(0),
  };
}

async function passTime(time: HarnessClockBundle, ms: number): Promise<void> {
  for (let passed = 0; passed < ms; passed += 250) {
    time.clock.advance(Math.min(250, ms - passed));
    await settle();
  }
}

async function bodiesOn(
  db: SqlClient,
  name: ListName
): Promise<readonly string[]> {
  const rows = await db.query(LISTS[name].rows);
  return rows.map((row) => String(row['body'])).toSorted();
}

export async function openDesk(options: DeskOptions = {}) {
  const world = await openWorld();
  const { db, time, office, server } = world;
  let app = await startApp(world, options);
  return {
    asked: server.asked,
    db,
    office,
    server,
    link: () => app.link,
    engine: () => app.engine,
    setForeground: (isForeground: boolean) => app.setForeground(isForeground),
    askedSince: (first: number) => server.asked.slice(first),
    async save(mutation: Mutation<Record<string, never>>): Promise<void> {
      await app.client.mutate(mutation, {});
      await settle();
    },
    async echo(): Promise<void> {
      for (const { topic, message } of server.echoes.splice(0))
        app.link.deliver(topic, message);
      await settle();
    },
    change: (name: ListName, id: string, body: string) => ({
      topic: LISTS[name].topic,
      message: office.write(name, id, body),
    }),
    pass: (ms: number) => passTime(time, ms),
    shows: (name: ListName) => bodiesOn(db, name),
    open: (name: ListName) => app.engine.subscribeQuery(name, {}),
    async reopen(): Promise<void> {
      await app.engine.disconnect();
      app = await startApp(world, options);
    },
    async close(): Promise<void> {
      await app.engine.disconnect();
      await db.disconnect();
    },
  };
}
