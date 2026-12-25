import { expect, test } from 'bun:test';
import {
  claimReleaseData,
  migratePostgresApp,
  selectMigrateDatabaseUrl,
} from '@product/app-shell-server/migrate';

// regression: deploy-migrate-stale-database-url
test('migration prefers the live post-foundation database URL', () => {
  const staleInjected = new URL(
    'postgresql://ep-fancy-dream.us-east-1.aws.neon.tech/neondb'
  );
  staleInjected.username = 'owner';
  staleInjected.password = 'old';
  const liveFoundation = new URL(
    'postgresql://aws.connect.psdb.cloud/postgres'
  );
  liveFoundation.username = 'role';
  liveFoundation.password = 'new';

  expect(
    selectMigrateDatabaseUrl({
      injected: staleInjected.toString(),
      live: liveFoundation.toString(),
    })
  ).toBe(liveFoundation.toString());
});

test('a transaction pooler is rejected before claiming or modifying release data', async () => {
  for (const host of ['example-pooler.test', 'example.pooler.test']) {
    const databaseUrl = `postgresql://${host}/migration`;
    const reason = 'Postgres migrations require a direct connection';
    await expect(claimReleaseData(1, databaseUrl)).rejects.toThrow(reason);
    for (const phase of ['schema', 'indexes', 'all'] as const) {
      await expect(
        migratePostgresApp({ databaseUrl, phase, wait: true })
      ).rejects.toThrow(reason);
    }
  }
});
