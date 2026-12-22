import { defineTable } from '@pkgs/db-schema-root-shared-ts/define-table';
import { registerTablesOnFirstUse } from '@pkgs/db-schema-root-shared-ts/register-tables';

export const KV_TABLE = 'kv';

const kvTable = defineTable({
  domain: 'kv',
  name: 'kv',
  columns: {
    key: 'text',
    value: 'json',
  },
  uniqueIndexes: ['key'],
});

export const kvSchema = registerTablesOnFirstUse([kvTable]);
