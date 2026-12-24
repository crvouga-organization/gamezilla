import { defineTable } from '@platform/db-schema-shared/define-table';

export const clientConfigFixture = defineTable({
  domain: 'client_config',
  name: 'client_config',
  columns: { value: 'json' },
});
