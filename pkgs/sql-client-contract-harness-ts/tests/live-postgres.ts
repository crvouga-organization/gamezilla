import { afterAll, expect } from 'bun:test';
import { installPostgresSqliteCompat } from '@pkgs/postgres-sqlite-compat-shared-ts/install';
import { SqlClientImplBunPostgres } from '@pkgs/sql-client-postgres-server-ts/impl-bun-postgres';
import { createPostgresDbScope } from '@pkgs/sql-client-root-shared-ts/postgres-db-scope';
import { raw } from '@pkgs/sql-root-shared-ts/sql';
import { dropTables } from './drop-tables';
import { CONTRACT_FACTORIES } from './registry';

const port = process.env['SQL_CONTRACT_PORT'];
const password = process.env['SQL_CONTRACT_PASSWORD'];
if (
  !port ||
  !/^\d+$/.test(port) ||
  !password ||
  !/^[a-f0-9]{48}$/.test(password)
) {
  throw new Error('Run the live contract via verify-postgres.sh');
}
const url = `postgres://postgres:${password}@127.0.0.1:${port}/postgres`;
function registerLivePostgres(url: string): void {
  let opened = false;
  CONTRACT_FACTORIES.push({
    kind: 'bun-postgres',
    name: 'bun-postgres',
    dialect: 'postgres',
    always: false,
    open: async () => {
      const client = SqlClientImplBunPostgres.connect(
        url,
        createPostgresDbScope('public')
      );
      try {
        await client.connect();
        await installPostgresSqliteCompat({ sqlClient: client });
        if (!opened) {
          const statement = client.prepare(
            raw<{ n: number; large: string; label: string }>(
              "SELECT 42::int8 AS n, 9223372036854775807::int8 AS large, '42'::text AS label"
            )
          );
          expect(await statement.query()).toEqual([
            { n: 42, large: '9223372036854775807', label: '42' },
          ]);
          opened = true;
        }
        return {
          kind: 'bun-postgres',
          name: 'bun-postgres',
          dialect: 'postgres',
          client,
          cleanup: (tables) => dropTables(client, tables, 'postgres'),
          close: () => client.disconnect(),
        };
      } catch (error) {
        await client.disconnect();
        throw error;
      }
    },
  });

  afterAll(() => {
    expect(opened, 'live PostgreSQL contract was bypassed').toBe(true);
  });
}
registerLivePostgres(url);
