import { createNoopLogger } from '@platform/logger-shared/logger';
import { writeUtf8 } from '@platform/object-store-shared/helpers';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { createEmulatesPostgresSqlClient } from '@platform/sql-client-postgres-server/impl-emulates-postgres';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';
import { AppRecovery } from '@product/app-shell-server/app-recovery';
import { reconcileDeclaredPostgresSchemas } from '@product/app-shell-server/reconcile-declared-schemas';
import { appPostgresDbScope } from '@product/infra-storage-shared/scope';

export const stamp = '2026-12-01T12:00:00.000Z';
function unused(): never {
  throw new Error('no rooms participate in the recovery fixture');
}
type Observer = {
  onRead: (text: string) => Promise<void>;
  writes: number;
  failOnWrite?: number;
  modes: (string | undefined)[];
};

function observeStatements(db: SqlClient, events: Observer): SqlClient {
  return {
    connect: () => db.connect(),
    disconnect: () => db.disconnect(),
    prepare: (q) => db.prepare(q),
    query: async (q) => {
      const rows = await db.query(q);
      await events.onRead(q.sql);
      return rows;
    },
    run: (q) => {
      events.writes++;
      if (events.failOnWrite === events.writes)
        throw new Error('interrupted restore');
      return db.run(q);
    },
    transaction: (fn, mode) => db.transaction(fn, mode),
  };
}

function observe(db: SqlClient, events: Observer): SqlClient {
  return {
    ...observeStatements(db, events),
    transaction: (fn, mode) => {
      events.modes.push(mode);
      return db.transaction((tx) => fn(observeStatements(tx, events)), mode);
    },
  };
}

export async function fixture() {
  const dbScope = appPostgresDbScope();
  const { sqlClient: db } = createEmulatesPostgresSqlClient({
    seed: 2,
    dbScope,
  });
  const ports = createHarnessAdapters({ seed: 2, startMs: Date.parse(stamp) });
  const objectStore = new ObjectStoreImplInMemory();
  const events: Observer = {
    onRead: async () => undefined,
    writes: 0,
    modes: [],
  };
  const recovery = new AppRecovery(observe(db, events), {
    objectStore,
    ...ports,
    rooms: {
      read: unused,
      hasAuthority: unused,
      setAvailability: unused,
      send: unused,
      disconnect: unused,
      sendAndDisconnect: unused,
      eraseIdentity: unused,
    },
  });
  try {
    await reconcileDeclaredPostgresSchemas({
      sqlClient: db,
      dbScope,
      logger: createNoopLogger(),
      clock: ports.clock,
      skipAdvisoryLock: true,
      skipIndexReconcile: true,
    });
    await db.run(
      sql`INSERT INTO chess_multiplayer_games (id, created_at, updated_at, revision) VALUES ('game', ${stamp}, ${stamp}, 0)`
    );
    return {
      db,
      recovery,
      objectStore,
      events,
      replaceCheckpoint: (copy: object) =>
        writeUtf8(
          objectStore,
          'recovery/checkpoint.json',
          JSON.stringify(copy)
        ),
      [Symbol.asyncDispose]: () => db.disconnect(),
    };
  } catch (error) {
    await db.disconnect();
    throw error;
  }
}
