// @sql-vendor-ok
import {
  columnExpansion,
  tableExpansion,
} from '@platform/db-schema-postgres-shared/emit';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import {
  grantTable,
  redactHistory,
  redactionShape,
} from './history-privileges';

const assertRoles = sql`DO $check$
DECLARE who name;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname='delivery_api' AND nspowner=current_user::regrole)
    THEN RAISE EXCEPTION 'Unexpected owner of delivery API'; END IF;
  FOREACH who IN ARRAY ARRAY['runtime','delivery'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname=who AND NOT rolsuper
      AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolreplication AND NOT rolbypassrls)
      OR has_database_privilege(who,current_database(),'CREATE')
      OR EXISTS (SELECT 1 FROM pg_namespace WHERE nspname IN ('public','delivery_api')
        AND has_schema_privilege(who,oid,'CREATE'))
      OR EXISTS (SELECT 1 FROM pg_roles WHERE rolname<>who AND pg_has_role(who,oid,'MEMBER'))
      OR EXISTS (SELECT 1 FROM pg_class WHERE relowner=who::regrole AND relnamespace='public'::regnamespace)
    THEN RAISE EXCEPTION 'Unexpected administrative privileges for %',who; END IF;
  END LOOP;
END $check$`;

const grantExisting = sql`DO $grant$
DECLARE rel name;
BEGIN
  FOR rel IN SELECT c.relname FROM pg_class c
    WHERE c.relnamespace='public'::regnamespace AND c.relkind='r'
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid='pg_class'::regclass AND d.objid=c.oid AND d.deptype='e')
  LOOP
    PERFORM delivery_api.grant_table(rel);
  END LOOP;
END $grant$`;

export async function installDelivery(client: SqlClient) {
  await client.transaction(async (tx) => {
    await tx.run(sql`SET LOCAL lock_timeout='3s'`);
    await tx.run(sql`CREATE SCHEMA IF NOT EXISTS delivery_api`);
    await tx.run(sql`REVOKE CREATE ON SCHEMA public FROM PUBLIC`);
    await tx.run(
      sql`REVOKE ALL ON SCHEMA delivery_api FROM PUBLIC, runtime, delivery`
    );
    await tx.run(assertRoles);
    await tx.run(sql`GRANT USAGE ON SCHEMA public TO runtime, delivery`);
    await tx.run(
      sql`GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO runtime, delivery`
    );
    await tx.run(redactionShape);
    await tx.run(redactHistory);
    await tx.run(grantTable);
    await tx.run(grantExisting);
    await tx.run(columnExpansion);
    await tx.run(tableExpansion);
    await tx.run(
      sql`REVOKE ALL ON ALL FUNCTIONS IN SCHEMA delivery_api FROM PUBLIC, runtime, delivery`
    );
    await tx.run(sql`GRANT USAGE ON SCHEMA delivery_api TO delivery`);
    await tx.run(
      sql`GRANT EXECUTE ON FUNCTION delivery_api.add_column(text,jsonb), delivery_api.create_table(text,jsonb,jsonb) TO delivery`
    );
  });
}
