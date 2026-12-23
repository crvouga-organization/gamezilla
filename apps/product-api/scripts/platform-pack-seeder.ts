import { seedPlatformPacks } from '@product/runtime-server/seed-platform-packs';
import type { Clock } from '@platform/clock-shared/types';
import type {
  DatabaseSeeder,
  DatabaseSeederContext,
} from '@platform/db-migrate-shared/database-seeder';

export class PlatformPackSeeder implements DatabaseSeeder {
  constructor(private readonly clock: Clock) {}

  seed(ctx: DatabaseSeederContext): Promise<void> {
    return seedPlatformPacks({
      sqlClient: ctx.sqlClient,
      logger: ctx.logger,
      clock: this.clock,
    });
  }
}
