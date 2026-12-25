import { defineTable } from '@platform/db-schema-shared/define-table';
import { registerTablesOnFirstUse } from '@platform/db-schema-shared/register-tables';

const entityStoreTable = defineTable({
  domain: 'entity_store',
  name: 'entity_store',
  columns: {
    namespace: 'text',
    type: 'text',
    external_id: 'text',
    owner_id: 'text',
    data: 'json',
  },
  indexes: [['namespace', 'owner_id']],
  uniqueIndexes: [['namespace', 'type', 'external_id']],
});

export const entityStoreSchema = registerTablesOnFirstUse([entityStoreTable]);
