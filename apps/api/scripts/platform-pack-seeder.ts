import { seedPlatformPacks } from '@product/app-shell-server/seed-platform-packs';
import type { Clock } from '@platform/clock-shared/types';
import type {
  DatabaseSeeder,
  DatabaseSeederContext,
} from '@platform/db-seed-shared/database-seeder';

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
