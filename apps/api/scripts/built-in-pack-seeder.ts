import type { Clock } from '@platform/clock-shared/types';
import type {
  DatabaseSeeder,
  DatabaseSeederContext,
} from '@platform/db-seed-shared/database-seeder';
import { seedBuiltInPacks } from '@product/app-shell-server/seed-built-in-packs';

export class BuiltInPackSeeder implements DatabaseSeeder {
  constructor(private readonly clock: Clock) {}

  seed(ctx: DatabaseSeederContext): Promise<void> {
    return seedBuiltInPacks({
      sqlClient: ctx.sqlClient,
      logger: ctx.logger,
      clock: this.clock,
    });
  }
}
