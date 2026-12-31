import { defineTable } from '@platform/db-schema-shared/define-table';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import type { Schema } from '@platform/db-schema-shared/types';

export const MIGRATIONS_TABLE = 'db_migrations';

export const migrationsSchema: Schema = registerTables([
  defineTable({
    domain: 'db',
    name: MIGRATIONS_TABLE,
    columns: {
      name: 'text',
      hash: 'text',
      applied_at: 'integer',
    },
  }),
]);
