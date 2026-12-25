import type { Logger } from '@platform/logger-shared/logger';
import type { SqlClient } from '@platform/sql-client-shared/interface';

export type DatabaseSeederContext = {
  readonly sqlClient: SqlClient;
  readonly logger: Logger;
};

export interface DatabaseSeeder {
  seed(ctx: DatabaseSeederContext): Promise<void>;
}
