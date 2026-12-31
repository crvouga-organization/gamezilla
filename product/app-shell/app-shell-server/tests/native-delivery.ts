import { expect } from 'bun:test';
import { lstatSync } from 'node:fs';
import {
  addColumnStatement,
  createTableStatement,
  requiresAdditiveDelivery,
} from '@platform/db-schema-postgres-shared/delivery';
import { openPgClient } from '@platform/sql-client-postgres-server/connect';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { installDelivery } from '@product/app-shell-server/install-delivery';
import { deliverTables } from '@product/app-shell-server/reconcile-declared-schemas';
import { appPostgresDbScope } from '@product/infra-storage-shared/scope';

const roles = { runtime: 'r_9370fe', delivery: 'd_8620bc' };
async function role(root: string, user: 'drill' | 'runtime' | 'delivery') {
  const { sqlClient } = await openPgClient({
    connectionString:
      'postgresql://' +
      (user === 'drill' ? user : roles[user]) +
      '@' +
      encodeURIComponent(root) +
      ':5432/boundary?sslmode=disable',
    dbScope: appPostgresDbScope(),
  });
  return { db: sqlClient, [Symbol.asyncDispose]: () => sqlClient.disconnect() };
}

async function forbidden(db: SqlClient) {
  for (const operation of [
    sql`ALTER TABLE profile DROP COLUMN created_at`,
    sql`ALTER TABLE profile ALTER COLUMN created_at SET NOT NULL`,
    sql`ALTER TABLE profile RENAME TO renamed`,
    sql`DROP TABLE profile`,
    sql`TRUNCATE profile`,
    sql`CREATE SCHEMA rogue`,
    sql`CREATE VIEW public.rogue AS SELECT 1`,
    sql`ALTER TABLE profile ADD UNIQUE (created_at)`,
    sql`SET ROLE drill`,
  ])
    await expect(db.run(operation)).rejects.toThrow(
      /permission denied|must be owner/
    );
}

async function verify(root: string | undefined) {
  if (!root || !/^\/tmp\/pg-drill-[A-Za-z0-9]+$/.test(root))
    throw new Error('Expected a private PostgreSQL scratch directory');
  const dir = lstatSync(root);
  expect(dir.isDirectory()).toBe(true);
  expect(dir.mode & 0o077).toBe(0);
  await using owner = await role(root, 'drill');
  const location = await owner.db.query(
    sql<{
      socket: string;
    }>`SELECT socket FROM delivery_session`
  );
  expect(location).toEqual([{ socket: root }]);
  expect(await requiresAdditiveDelivery(owner.db)).toBe(false);
  await owner.db.run(sql`CREATE SEQUENCE public.delivery_counter`);
  await owner.db.run(sql`GRANT CREATE ON SCHEMA public TO r_9370fe`);
  await expect(installDelivery(owner.db, roles)).rejects.toThrow(
    'Unexpected administrative privileges'
  );
  await owner.db.run(sql`REVOKE CREATE ON SCHEMA public FROM r_9370fe`);
  await installDelivery(owner.db, roles);
  await using delivery = await role(root, 'delivery');
  await using runtime = await role(root, 'runtime');
  expect(await requiresAdditiveDelivery(delivery.db)).toBe(true);
  expect(await requiresAdditiveDelivery(owner.db)).toBe(true);
  await delivery.db.transaction((tx) =>
    deliverTables(tx, appPostgresDbScope())
  );
  await immutableEvents(runtime.db, delivery.db);
  await owner.db.run(
    sql`GRANT UPDATE, DELETE ON sync_engine_external_events TO r_9370fe`
  );
  await owner.db.run(
    sql`GRANT INSERT, UPDATE ON sync_engine_external_events TO d_8620bc`
  );
  await installDelivery(owner.db, roles);
  await immutableEvents(runtime.db, delivery.db);
  await delivery.db.transaction((tx) =>
    deliverTables(tx, appPostgresDbScope())
  );
  await runtime.db.run(
    sql`DO $$ BEGIN PERFORM nextval('public.delivery_counter'); END $$`
  );
  await delivery.db.run(
    sql`DO $$ BEGIN PERFORM nextval('public.delivery_counter'); END $$`
  );
  await expect(
    delivery.db.run(sql`DELETE FROM delivery_api.principals`)
  ).rejects.toThrow();
  await forbidden(runtime.db);
  await forbidden(delivery.db);
  await durableHistory(runtime.db, delivery.db);
  await verifyExpansion(runtime.db, delivery.db);
  process.stdout.write('PostgreSQL delivery drill passed.\n');
}
if (import.meta.main) await verify(process.argv[2]);

async function immutableEvents(runtime: SqlClient, delivery: SqlClient) {
  const receipt = sql`INSERT INTO sync_engine_external_events
    (id,source,event_id,order_key,payload,status,attempts,next_attempt_at,created_at,updated_at,deleted_at)
    VALUES ('receipt','provider','event','order','original','received',0,'2026-01-01T00:00:00Z','2026-01-01T00:00:00Z','2026-01-01T00:00:00Z',NULL)
    ON CONFLICT (source,event_id) DO NOTHING`;
  await runtime.run(receipt);
  await expect(delivery.run(receipt)).rejects.toThrow('permission denied');
  for (const db of [runtime, delivery]) {
    for (const op of [
      sql`UPDATE sync_engine_external_events SET payload='edited'`,
      sql`UPDATE sync_engine_external_events SET id='other'`,
      sql`UPDATE sync_engine_external_events SET source='other'`,
      sql`UPDATE sync_engine_external_events SET event_id='other'`,
      sql`UPDATE sync_engine_external_events SET order_key=NULL`,
      sql`UPDATE sync_engine_external_events SET created_at=NULL`,
      sql`UPDATE sync_engine_external_events SET deleted_at='2026-01-01T00:00:00Z'`,
      sql`DELETE FROM sync_engine_external_events`,
    ])
      await expect(db.run(op)).rejects.toThrow('permission denied');
  }
  await expect(
    delivery.run(sql`UPDATE sync_engine_external_events SET status='abandoned'`)
  ).rejects.toThrow('permission denied');
  await runtime.run(sql`UPDATE sync_engine_external_events
    SET attempts=attempts+1,lease_until='2026-01-01T00:00:00Z',next_attempt_at='2026-01-01T00:00:00Z',last_error=NULL,updated_at='2026-01-01T00:00:00Z'`);
  await runtime.run(sql`UPDATE sync_engine_external_events
    SET status='processed',processed_at='2026-01-01T00:00:00Z',lease_until=NULL,updated_at='2026-01-01T00:00:00Z'`);
  expect(
    await delivery.query(
      sql<{
        payload: string;
        status: string;
      }>`SELECT payload,status FROM sync_engine_external_events`
    )
  ).toEqual([{ payload: 'original', status: 'processed' }]);
}

async function seedHistory(runtime: SqlClient) {
  await runtime.run(
    sql`INSERT INTO match_history(id,white_id,black_id,meta,payload) VALUES ('m','one','two',5,'original')`
  );
  await runtime.run(
    sql`INSERT INTO match_history_extra_seats(id,match_id,owner_id,seat) VALUES ('s','m','three',2)`
  );
  await runtime.run(
    sql`INSERT INTO match_history_spaces(id,match_id,space_id) VALUES ('r','m','room')`
  );
  await runtime.run(
    sql`INSERT INTO game_finished_sessions(id,white_id,record,outcome) VALUES ('g','one','{"moves":[1,2],"person":"one","turn":{"tournamentSeats":["one","two"]}}','won')`
  );
}
async function durableHistory(runtime: SqlClient, delivery: SqlClient) {
  await seedHistory(runtime);
  await forbiddenChanges(runtime);
  await forbiddenChanges(delivery);
  await expect(
    delivery.run(sql`INSERT INTO match_history(id) VALUES ('forged')`)
  ).rejects.toThrow('permission denied');
  await expect(
    runtime.run(sql`UPDATE match_history SET white_id='another'`)
  ).rejects.toThrow('Invalid match');
  await expect(
    runtime.run(sql`UPDATE match_history SET meta=4`)
  ).rejects.toThrow('Invalid match');
  await expect(
    runtime.run(sql`UPDATE match_history_extra_seats SET owner_id='another'`)
  ).rejects.toThrow('Invalid seat');
  await expect(
    runtime.run(sql`UPDATE game_finished_sessions SET record='{"moves":[]}'`)
  ).rejects.toThrow('Invalid replay');
  await expect(
    runtime.run(sql`UPDATE game_finished_sessions SET white_id='another'`)
  ).rejects.toThrow('Invalid participant');
  await runtime.run(
    sql`UPDATE match_history SET white_id=NULL,meta=1073741829 WHERE white_id='one'`
  );
  await runtime.run(sql`UPDATE match_history SET meta=5368709125 WHERE id='m'`);
  await runtime.run(
    sql`UPDATE match_history_extra_seats SET owner_id=NULL WHERE owner_id='three'`
  );
  await runtime.run(
    sql`UPDATE game_finished_sessions SET white_id='deleted:g:white', record='{"moves":[1,2],"person":"deleted","turn":{"tournamentSeats":["deleted","two"]}}' WHERE id='g'`
  );
  await runtime.run(
    sql`UPDATE game_finished_sessions SET record='{"moves":[1,2],"person":"deleted","turn":{"tournamentSeats":["deleted","deleted"]}}' WHERE id='g'`
  );
  await expect(
    runtime.run(sql`UPDATE match_history SET meta=5`)
  ).rejects.toThrow('Invalid match');
  await expect(
    runtime.run(sql`UPDATE match_history SET white_id='one'`)
  ).rejects.toThrow('Invalid match');
  expect(
    await runtime.query(
      sql<{
        payload: string;
        white_id: string | null;
      }>`SELECT payload,white_id FROM match_history WHERE id='m'`
    )
  ).toEqual([{ payload: 'original', white_id: null }]);
}

async function forbiddenChanges(db: SqlClient) {
  for (const op of [
    sql`UPDATE match_history SET payload='edited'`,
    sql`UPDATE match_history SET ratings=9`,
    sql`UPDATE match_history SET deleted_at=created_at`,
    sql`UPDATE match_history_spaces SET space_id='another'`,
    sql`UPDATE game_finished_sessions SET outcome='edited'`,
    sql`DELETE FROM match_history`,
    sql`DELETE FROM match_history_extra_seats`,
    sql`DELETE FROM match_history_spaces`,
    sql`DELETE FROM game_finished_sessions`,
  ])
    await expect(db.run(op)).rejects.toThrow('permission denied');
}

async function verifyExpansion(runtime: SqlClient, delivery: SqlClient) {
  await expect(
    runtime.run(
      addColumnStatement('profile', '{"name":"shadow","type":"text"}')
    )
  ).rejects.toThrow('permission denied');
  await expect(
    delivery.run(
      addColumnStatement('profile', '{"name":"shadow","type":"text NOT NULL"}')
    )
  ).rejects.toThrow('Invalid column');
  await expect(
    delivery.run(createTableStatement('profile', '[]', '[]'))
  ).rejects.toThrow('already exists');
  await runtime.run(sql`INSERT INTO profile (id) VALUES ('old')`);
  await delivery.run(
    addColumnStatement(
      'profile',
      '{"name":"shadow","type":"text","release":99}'
    )
  );
  await runtime.run(sql`INSERT INTO profile (id) VALUES ('new')`);
  await delivery.transaction((tx) => deliverTables(tx, appPostgresDbScope()));
  expect(
    await runtime.query(sql<{ id: string }>`SELECT id FROM profile ORDER BY id`)
  ).toEqual([{ id: 'new' }, { id: 'old' }]);
}
