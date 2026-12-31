import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import { createOwnerRuntime } from '@platform/sql-client-sqlite-web-client/owner-runtime';
import sql from '@platform/sql-shared/sql';

async function deviceWithUnsentWrite(
  fullOpens: number,
  message: string,
  migrate?: () => Promise<void>
) {
  const file = SqlClientImplEmulatesSqlite.open({ seed: 1 });
  await file.connect();
  await file.run(sql`CREATE TABLE unsent (id TEXT PRIMARY KEY)`);
  await file.run(sql`INSERT INTO unsent (id) VALUES (${'note-1'})`);
  let refusals = fullOpens;
  let wipes = 0;
  const runtime = createOwnerRuntime({
    dbName: 'user_740c685e6cc0',
    timers: createHarnessClock().timers,
    logger: createNoopLogger(),
    ...(migrate ? { migrate } : {}),
    createOwner: () => ({
      open: () => {
        if (refusals > 0) {
          refusals -= 1;
          return Promise.reject(new Error(message));
        }
        return Promise.resolve(file);
      },
      close: () => Promise.resolve(),
      release: () => undefined,
      resetStore: async () => {
        wipes += 1;
        await file.run(sql`DROP TABLE IF EXISTS unsent`);
      },
    }),
  });
  return {
    runtime,
    wipes: () => wipes,
    unsent: async () =>
      (
        await runtime
          .getClient()
          .query(sql<{ id: string }>`SELECT id FROM unsent ORDER BY id`)
      ).map((row) => row.id),
    dispose: async () => {
      runtime.release();
      await file.disconnect();
    },
  };
}

async function openUntilRoom(
  runtime: ReturnType<typeof createOwnerRuntime>,
  attempts: number
): Promise<readonly string[]> {
  const failures: string[] = [];
  for (let i = 0; i < attempts; i++) {
    try {
      await runtime.open();
      return failures;
    } catch (error) {
      failures.push(error instanceof Error ? error.message : String(error));
    }
  }
  return failures;
}

// regression: storage-full-open-erases-unsent-work
test('a full store at open keeps the unsent write instead of erasing the database', async () => {
  const device = await deviceWithUnsentWrite(
    1,
    'SQLITE_FULL: database or disk is full'
  );
  try {
    const failures = await openUntilRoom(device.runtime, 2);
    expect(failures).toEqual(['SQLITE_FULL: database or disk is full']);
    expect(device.wipes()).toBe(0);
    expect(await device.unsent()).toEqual(['note-1']);
  } finally {
    await device.dispose();
  }
});

test('a browser quota error during migration keeps the unsent write until space is free', async () => {
  const error = new Error(
    'migrateLocalSchema failed: The quota has been exceeded.',
    {
      cause: Object.assign(new Error('The quota has been exceeded.'), {
        name: 'QuotaExceededError',
      }),
    }
  );
  let full = true;
  const device = await deviceWithUnsentWrite(0, '', async () => {
    if (!full) return;
    full = false;
    throw error;
  });
  try {
    const failures = await openUntilRoom(device.runtime, 2);
    expect(device.wipes()).toBe(0);
    expect(failures).toEqual([error.message]);
    expect(await device.unsent()).toEqual(['note-1']);
  } finally {
    await device.dispose();
  }
});
