import { registerTablesOnFirstUse } from '@platform/db-schema-shared/register-tables';
import { BOOT_TABLES } from './boot-tables';

const tables = Object.values(BOOT_TABLES).flat();

export const localSchema = {
  domainSchema: registerTablesOnFirstUse(tables),
  cacheTableNames: tables.map((table) => table.name).sort(),
};
