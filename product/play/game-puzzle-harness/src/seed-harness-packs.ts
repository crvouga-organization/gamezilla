import {
  type PlatformPackSet,
  SeedPlatformPacks,
} from '@product/puzzle-catalogue-server/seed-platform-packs';
import { createNoopLogger } from '@platform/logger-shared/logger';
import type { SqlClient } from '@platform/sql-client-shared/interface';

const PACKS_SEEDED_AT = Date.UTC(2026, 0, 1);

export async function seedHarnessPacks(
  sqlClient: SqlClient,
  sets: readonly PlatformPackSet[]
): Promise<void> {
  await new SeedPlatformPacks(sqlClient, {
    clock: { now: () => PACKS_SEEDED_AT },
    logger: createNoopLogger(),
    pubsub: null,
  }).run(sets);
}
