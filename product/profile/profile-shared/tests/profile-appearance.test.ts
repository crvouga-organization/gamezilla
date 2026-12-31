import { expect, test } from 'bun:test';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import {
  attachRequestReadScope,
  requestReadSharing,
} from '@platform/sql-client-shared/statement-cache';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import type { QueryCtx } from '@platform/sync-engine-shared/queries-types';
import { parseStandardSchema } from '@platform/sync-engine-shared/standard-schema';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { FIRST_PET } from '@product/permissions-shared/dinosaur';
import { ownProfileDetails } from '@product/profile-shared/own-profile-details-query';
import { ownProfile } from '@product/profile-shared/own-profile-query';
import {
  DEFAULT_PROFILE_APPEARANCE,
  dinosaurFromAvatar,
  savedProfileAppearance,
} from '@product/profile-shared/profile-appearance';
import { readLanguage } from '@product/profile-shared/saved-language';
import { profileDetailsByOwnerSql } from '@product/profile-shared/social-row-sql';
import { PROFILE_TABLES } from '@product/profile-shared/tables';
import { updateProfileAppearanceMutation } from '@product/profile-shared/update-profile-appearance-mutation';

test('only one approved choice may be changed and callers cannot supply an owner', async () => {
  for (const change of [
    {},
    { language: 'fr' },
    { language: 'pl', ownerId: 'bob' },
    { language: 'ar', pet: null },
    { pet: { ...FIRST_PET, name: ' ' } },
    { pet: { ...FIRST_PET, shared: 'true' } },
    { pet: { ...FIRST_PET, look: { ...FIRST_PET.look, hat: 'custom' } } },
    { pet: { ...FIRST_PET, name: 'Alice<script>' } },
    { pet: { ...FIRST_PET, ownerId: 'bob' } },
    { showBadge: '1' },
    { pet: null, showBadge: true },
    { ownerId: 'bob', pet: { ...FIRST_PET, shared: true, name: 'Mochi' } },
    { actorId: 'bob', showBadge: false },
  ]) {
    expect(
      (await parseStandardSchema(updateProfileAppearanceMutation.args, change))
        .ok
    ).toBe(false);
  }
  expect(savedProfileAppearance(undefined)).toEqual(DEFAULT_PROFILE_APPEARANCE);
  expect(
    savedProfileAppearance({
      show_badge: 'true',
      profile_pet: 'unknown',
    })
  ).toEqual(DEFAULT_PROFILE_APPEARANCE);
});

test('an avatar and a private language share one startup read without widening the rows', async () => {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  try {
    await reconcileSqliteSchema(db, registerTables(PROFILE_TABLES));
    const avatar = JSON.stringify({ style: 'dinosaur', seed: 'abc' });
    const language = JSON.stringify({ ui: 'ar' });
    await db.run(
      sql`INSERT INTO profile (id, avatar_config) VALUES ('alice', ${avatar})`
    );
    await db.run(sql`
      INSERT INTO profile_details (id, owner_id, languages)
      VALUES ('alice', 'alice', ${language})
    `);
    const widths: number[][] = [];
    const ctx: QueryCtx = {
      db: attachRequestReadScope({
        query: async (q) => {
          const rows = await db.query(sql<Record<string, unknown>>`${q}`);
          widths.push(rows.map((row) => Object.keys(row).length));
          return rows;
        },
      }),
      env: {
        actorId: 'alice',
        deviceId: 'phone',
        accountId: 'alice',
        isAnon: false,
        now: () => new Date('2026-12-01T12:00:00.000Z'),
      },
    };
    requestReadSharing.setBatchQueryNames(
      ctx.db,
      new Set(['ownProfile', 'ownProfileDetails'])
    );
    const [profile, details] = await Promise.all([
      ownProfile.run(ctx, {}),
      ownProfileDetails.run(ctx, {}),
    ]);
    expect(profile['profile']?.[0]).toMatchObject({ avatar_config: avatar });
    expect(profile['profile']?.[0]).not.toHaveProperty('languages');
    expect(details['profile_details']?.[0]).toMatchObject({
      languages: language,
    });
    expect(details['profile_details']?.[0]).not.toHaveProperty('avatar_config');
    expect(widths).toEqual([[32, 32]]);
  } finally {
    await db.disconnect();
  }
});

test('only the owner syncs saved preferences, including when the profile reads are batched at startup', async () => {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  try {
    await reconcileSqliteSchema(db, registerTables(PROFILE_TABLES));
    await db.run(sql`
      INSERT INTO profile_details (id, owner_id, city, profile_pet, show_badge)
      VALUES ('alice', 'alice', 'Paris', ${JSON.stringify({ ...FIRST_PET, shared: true, name: 'Mochi' })}, TRUE)
    `);
    const ctx: QueryCtx = {
      db: attachRequestReadScope({
        query: (q) => db.query(sql<Record<string, unknown>>`${q}`),
      }),
      env: {
        actorId: 'alice',
        deviceId: 'phone',
        accountId: 'alice',
        isAnon: false,
        now: () => new Date('2026-12-01T12:00:00.000Z'),
      },
    };
    const mutation = {
      tx: db,
      env: {
        ...ctx.env,
        contentRules: shippedModerationRules().at(ctx.env.now().getTime()),
        createId: () => 'unused',
      },
    };
    await updateProfileAppearanceMutation.run(mutation, { language: 'pl' });
    const standalone = await ownProfileDetails.run(ctx, {});
    requestReadSharing.setBatchQueryNames(
      ctx.db,
      new Set(['ownProfile', 'ownProfileDetails'])
    );
    const batched = await ownProfileDetails.run(ctx, {});
    expect(batched).toEqual(standalone);
    const [local] = await db.query(profileDetailsByOwnerSql('alice'));
    for (const row of [batched['profile_details']?.[0], local]) {
      expect(row?.['languages']).toBe('{"ui":"pl"}');
      expect(savedProfileAppearance(row)).toEqual({
        showBadge: true,
        pet: { ...FIRST_PET, shared: true, name: 'Mochi' },
      });
    }
    const other = await ownProfileDetails.run(
      { ...ctx, env: { ...ctx.env, actorId: 'bob', accountId: 'bob' } },
      {}
    );
    expect(other['profile_details']).toEqual([]);
    await updateProfileAppearanceMutation.run(mutation, { pet: null });
    await updateProfileAppearanceMutation.run(mutation, { language: 'device' });
    expect(await db.query(profileDetailsByOwnerSql('alice'))).toMatchObject([
      { city: 'Paris', show_badge: 1, profile_pet: null, languages: null },
    ]);
  } finally {
    await db.disconnect();
  }
});

test('missing, old and malformed looks resolve to the same neutral dinosaur', () => {
  for (const avatar of [
    null,
    { style: 'funEmoji', seed: 'old', options: {} },
    {
      style: 'dinosaur',
      seed: '',
      options: { ...FIRST_PET.look, style: 'untrusted' },
    },
  ]) {
    expect(dinosaurFromAvatar(avatar)).toEqual(FIRST_PET.look);
  }
});

test('a missing, malformed or unsupported language follows the device', () => {
  for (const value of [null, '', '{', '[]', { ui: 'pt' }, { ui: 1 }])
    expect(readLanguage(value)).toBe('device');
  expect(readLanguage('{"ui":"en"}')).toBe('en');
  expect(readLanguage({ ui: 'ar' })).toBe('ar');
});
