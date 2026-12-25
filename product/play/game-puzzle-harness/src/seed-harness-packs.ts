import { createNoopLogger } from '@platform/logger-shared/logger';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import {
  type BuiltInPackSet,
  SeedBuiltInPacks,
} from '@product/puzzle-catalogue-server/seed-built-in-packs';

const PACKS_SEEDED_AT = Date.UTC(2026, 0, 1);

export async function seedHarnessPacks(
  sqlClient: SqlClient,
  sets: readonly BuiltInPackSet[]
): Promise<void> {
  await new SeedBuiltInPacks(sqlClient, {
    clock: { now: () => PACKS_SEEDED_AT },
    logger: createNoopLogger(),
    pubsub: null,
  }).run(sets);
}
