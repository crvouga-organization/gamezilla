import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import { parseStandardSchema } from '@platform/sync-engine-shared/standard-schema';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { PROFILE_TABLES } from '@product/profile-shared/tables';
import { updateProfileDetailsMutation } from '@product/profile-shared/update-profile-details-mutation';

const details = {
  city: 'Portland',
  region: 'Oregon',
  country: 'United States',
  timezone: 'America/Los_Angeles',
  playStyle: 'social',
} as const;
const legacy = { latitudeMicros: 45_517_000, longitudeMicros: -122_650_000 };

async function parse(input: unknown) {
  const result = await parseStandardSchema(
    updateProfileDetailsMutation.args,
    input
  );
  if (!result.ok) throw new Error('Expected a valid profile edit');
  return result.value;
}

function saveForOwner(tx: ReturnType<typeof SqlClientImplEmulatesSqlite.open>) {
  const now = () => new Date('2026-12-01T12:00:00.000Z');
  const env = {
    actorId: 'alice',
    accountId: 'alice',
    deviceId: 'phone',
    isAnon: false,
    createId: () => 'unused',
    now,
    contentRules: shippedModerationRules().at(now().getTime()),
  };
  return async (input: unknown) =>
    updateProfileDetailsMutation.run({ tx, env }, await parse(input));
}

test('a queued edit from an older client keeps the place but drops precise coordinates', async () => {
  for (const coordinates of [
    legacy,
    { latitudeMicros: 0, longitudeMicros: 0 },
    { latitudeMicros: null, longitudeMicros: 42 },
    { latitudeMicros: 17 },
    { longitudeMicros: null },
  ]) {
    expect(await parse({ ...details, ...coordinates })).toEqual(details);
  }
});

test('only an explicit removal clears the owner’s saved coordinates and a stale edit cannot put them back', async () => {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  try {
    await reconcileSqliteSchema(db, registerTables(PROFILE_TABLES));
    const save = saveForOwner(db);
    const read = () =>
      db.query(sql<Record<string, unknown>>`
        SELECT owner_id, city, region, country, timezone, play_style, languages,
          latitude_micros, longitude_micros FROM profile_details ORDER BY owner_id
      `);
    await save({ ...details, ...legacy });
    expect(await read()).toMatchObject([
      {
        owner_id: 'alice',
        city: 'Portland',
        latitude_micros: null,
        longitude_micros: null,
      },
    ]);
    await db.run(sql`
      UPDATE profile_details SET latitude_micros = 0, longitude_micros = 2000000,
        languages = 'fr' WHERE owner_id = 'alice'
    `);
    await db.run(sql`
      INSERT INTO profile_details (id, owner_id, latitude_micros, longitude_micros, languages)
      VALUES ('bob', 'bob', 3000000, 4000000, 'de')
    `);
    await save(details);
    const profiles = await read();
    const alice = present(profiles[0], 'owner profile');
    const bob = present(profiles[1], 'other profile');
    expect(bob).toMatchObject({
      owner_id: 'bob',
      latitude_micros: 3000000,
      longitude_micros: 4000000,
    });
    expect(alice).toMatchObject({
      city: 'Portland',
      region: 'Oregon',
      country: 'United States',
      timezone: 'America/Los_Angeles',
      play_style: 'social',
      languages: 'fr',
      latitude_micros: 0,
      longitude_micros: 2000000,
    });
    await save({ ...details, latitudeMicros: null, longitudeMicros: null });
    const cleared = { ...alice, latitude_micros: null, longitude_micros: null };
    expect(await read()).toEqual([cleared, bob]);
    await save({ ...details, ...legacy, city: 'Eugene' });
    expect(await read()).toEqual([{ ...cleared, city: 'Eugene' }, bob]);
  } finally {
    await db.disconnect();
  }
});
