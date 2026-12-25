import { defineTable } from '@platform/db-schema-shared/define-table';
import { registerTablesOnFirstUse } from '@platform/db-schema-shared/register-tables';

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
