import { assertProductSchema } from '@pkgs/db-schema-root-shared-ts/product-schema';
import { registerTables } from '@pkgs/db-schema-root-shared-ts/register-tables';
import { APP } from './app-subs';
import { RETIRED_POPULATION_TABLES } from './retired-population-tables';

export const APP_SCHEMA_DOMAINS = APP.domains;

export const appSchema = registerTables([
  ...APP.tables,
  ...RETIRED_POPULATION_TABLES,
]);

assertProductSchema(appSchema);

export const LOCAL_DOMAIN_TABLE_NAMES = APP.tableNames;
