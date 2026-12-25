import { defineTable } from '@pkgs/db-schema-root-shared-ts/define-table';
import { registerTablesOnFirstUse } from '@pkgs/db-schema-root-shared-ts/register-tables';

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
