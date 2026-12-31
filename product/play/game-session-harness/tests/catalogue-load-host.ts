import { reconcilePostgresSchema } from '@platform/db-schema-postgres-shared/reconcile-postgres-schema';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { writeUtf8 } from '@platform/object-store-shared/helpers';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import { drainOutbox } from '@platform/outbox-shared/drain';
import { reconcileOutboxPostgres } from '@platform/outbox-shared/reconcile';
import { openConcurrentPostgres } from '@platform/sql-client-harness/open-concurrent-postgres';
import sql from '@platform/sql-shared/sql';
import type {
  MutationEnv,
  ReplicatedMutationInput,
} from '@platform/sync-engine-shared/mutations-types';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import { drainAndNotifyOutbox } from '@product/app-root-server/outbox-drain';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { GAME_PUZZLE_SUB } from '@product/game-puzzle-shared/sub';
import { authorizeAppMutation } from '@product/permissions-shared/authorize-app-mutation';
import { permissionPolicyForAdmins } from '@product/permissions-shared/permission-policy';
import { uniqueTables } from '@product/permissions-shared/world';
import { catalogueLoadServers } from '@product/puzzle-catalogue-server/catalogue-load-server';
import { catalogueLoadId } from '@product/puzzle-import-shared/catalogue-load';
import {
  startCatalogueLoad,
  stopCatalogueLoad,
} from '@product/puzzle-import-shared/catalogue-load-mutations';
import { PUZZLE_CATALOGUE_SUB } from '@product/puzzle-import-shared/catalogue-load-sub';
import { catalogueSourcePartKey } from '@product/puzzle-import-shared/source-storage';
import { PILE_GAMES, PILE_HEADER, PILE_OFFER } from './pile-catalogue-game';

const AT = '2026-10-14T12:00:00.000Z';
export const HEADER = PILE_HEADER;
export const SAMPLE = 'one,pile:7:black,take1,1275,';
export const BROKEN_LINE = ['take1,', 'take1 bad,'] as const;
const SOURCE = PILE_OFFER.source.key;

type ConcurrentPostgres = Awaited<ReturnType<typeof openConcurrentPostgres>>;

export async function openCatalogueLoadHost() {
  const postgres = await openConcurrentPostgres('pool');
  try {
    await reconcilePostgresSchema(
      postgres.admin,
      registerTables(
        uniqueTables([
          ...BILLING_TABLES,
          ...GAME_PUZZLE_SUB.tables,
          ...PUZZLE_CATALOGUE_SUB.tables,
        ])
      ),
      postgres.dbScope
    );
    await reconcilePostgresSchema(
      postgres.admin,
      syncEngineServerSchema,
      postgres.dbScope
    );
    await reconcileOutboxPostgres(postgres.db, {
      dbScope: postgres.dbScope,
      alreadyInTransaction: false,
    });
    await postgres.db.run(sql`INSERT INTO client_config (id, value, created_at, updated_at)
      VALUES ('permission_policy', ${JSON.stringify(permissionPolicyForAdmins(['manager', 'other-manager']))}, ${AT}, ${AT})`);
    return catalogueLoadHost(postgres);
  } catch (error) {
    await postgres[Symbol.asyncDispose]();
    throw error;
  }
}

function catalogueEnv(createId: () => string) {
  return (actorId: string): MutationEnv => ({
    actorId,
    accountId: actorId,
    deviceId: 'phone',
    isAnon: false,
    now: () => new Date(AT),
    createId,
  });
}

function catalogueRunner(
  postgres: ConcurrentPostgres,
  env: ReturnType<typeof catalogueEnv>
) {
  return <A>(
    mutation: ReplicatedMutationInput<A>,
    args: A,
    actorId = 'manager'
  ) =>
    postgres.db.transaction(async (tx) => {
      const mutationEnv = env(actorId);
      const wrapped = wrapMutationDb(tx, mutationEnv).tx;
      await authorizeAppMutation({
        name: mutation.name,
        args,
        tx: wrapped,
        env: mutationEnv,
        serverNow: mutationEnv.now,
      });
      await mutation.run({ tx: wrapped, env: mutationEnv }, args);
    });
}

function pileOutboxRegistry(): OutboxConsumerRegistry {
  const registry = new OutboxConsumerRegistry();
  for (const server of catalogueLoadServers(PILE_GAMES))
    server.registerOutbox?.(registry);
  return registry;
}

type OutboxWiring = {
  readonly store: ObjectStoreImplInMemory;
  readonly clock: { now: () => number };
  readonly createId: () => string;
  readonly registry: OutboxConsumerRegistry;
  readonly published: { topic: string; data: unknown }[];
};

function notifyingDrain(postgres: ConcurrentPostgres, wiring: OutboxWiring) {
  let checkpoint = 0;
  return () =>
    drainAndNotifyOutbox({
      db: postgres.db,
      nextCheckpoint: () => String(++checkpoint),
      clock: wiring.clock,
      createId: wiring.createId,
      consumerRegistry: wiring.registry,
      topicMap: {
        ...GAME_PUZZLE_SUB.topicMap,
        ...PUZZLE_CATALOGUE_SUB.topicMap,
      },
      objectStore: wiring.store,
      pubsub: {
        publish: async (topic, data) => {
          wiring.published.push({ topic, data });
        },
        subscribe: () => () => {},
        status: () => 'connected',
        onStatus: () => () => {},
        close() {},
      },
    });
}

function uploadSteps(
  store: ObjectStoreImplInMemory,
  run: ReturnType<typeof catalogueRunner>
) {
  return {
    stage: (uploadId: string, part: number, content: string) =>
      writeUtf8(
        store,
        catalogueSourcePartKey(SOURCE, uploadId, part),
        content,
        'text/csv'
      ),
    start: (uploadId: string, chunks = 1, actorId = 'manager') =>
      run(
        startCatalogueLoad,
        {
          namespace: PILE_OFFER.namespace,
          source: SOURCE,
          uploadId,
          sourceId: uploadId,
          filename: 'pile.csv',
          chunks,
        },
        actorId
      ),
    stop: (uploadId: string, actorId = 'manager') =>
      run(stopCatalogueLoad, { uploadId }, actorId),
  };
}

function catalogueLoadHost(postgres: ConcurrentPostgres) {
  const store = new ObjectStoreImplInMemory();
  let id = 0;
  const createId = () => `id-${++id}`;
  const clock = { now: () => Date.parse(AT) };
  const env = catalogueEnv(createId);
  const run = catalogueRunner(postgres, env);
  const registry = pileOutboxRegistry();
  const published: { topic: string; data: unknown }[] = [];
  return {
    published,
    drainAndNotify: notifyingDrain(postgres, {
      store,
      clock,
      createId,
      registry,
      published,
    }),
    ...postgres,
    store,
    env,
    run,
    ...uploadSteps(store, run),
    drain: () =>
      drainOutbox({
        db: postgres.db,
        clock,
        createId,
        registry,
        limit: 1,
        objectStore: store,
        wrapConsumerTx: (tx) => wrapMutationDb(tx, env('manager')).tx,
      }),
    job: async () =>
      (
        await postgres.db.query(
          sql<{
            error: string | null;
            status: string;
          }>`SELECT * FROM chess_puzzle_load WHERE id = ${catalogueLoadId(PILE_OFFER.namespace)}`
        )
      )[0],
  };
}
