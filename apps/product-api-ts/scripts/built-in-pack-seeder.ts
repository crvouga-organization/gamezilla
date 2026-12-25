import { seedBuiltInPacks } from '@libs/runtime-server-ts/seed-built-in-packs';
import type { Clock } from '@pkgs/clock-shared-ts/types';
import type {
  DatabaseSeeder,
  DatabaseSeederContext,
} from '@pkgs/db-migrate-shared-ts/database-seeder';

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
