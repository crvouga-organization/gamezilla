import type { Schema } from '@platform/db-schema-shared/types';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { sqlite } from './driver';

export async function reconcileSqliteSchema(
  client: SqlClient,
  schema: Schema
): Promise<void> {
  const driver = sqlite(schema, client);
  try {
    await driver.reconcile();
  } catch (error) {
    const missing =
      error instanceof Error
        ? /no such table: (?:main\.)?([a-z_][a-z0-9_]*)$/i.exec(
            error.message
          )?.[1]
        : undefined;
    if (
      missing === undefined ||
      !Object.hasOwn(schema._declared.tables, missing)
    )
      throw error;
    await driver.reconcile();
  }
}
