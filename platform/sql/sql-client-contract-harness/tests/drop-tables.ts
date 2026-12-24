import type { SqlClient } from '@platform/sql-client-shared/interface';
import { raw } from '@platform/sql-shared/sql';
import type { SqlDialect } from './types';

export async function dropTables(
  client: SqlClient,
  tables: readonly string[],
  dialect: SqlDialect = 'postgres'
): Promise<void> {
  for (const table of tables) {
    const cascade = dialect === 'postgres' ? ' CASCADE' : '';
    await client.run(
      raw(`DROP TABLE IF EXISTS ${quoteIdent(table)}${cascade}`)
    );
  }
}

function quoteIdent(name: string): string {
  if (!/^[a-z_][a-z0-9_]*$/i.test(name)) {
    throw new Error(`dropTables: invalid table name ${name}`);
  }
  return `"${name}"`;
}
