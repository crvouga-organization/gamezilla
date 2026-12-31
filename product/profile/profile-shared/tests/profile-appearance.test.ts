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
import { ownPrivacySettings } from '@product/profile-shared/own-privacy-settings-query';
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
import { updateProfileDetailsMutation } from '@product/profile-shared/update-profile-details-mutation';

test('only one approved choice may be changed and callers cannot supply an owner', async () => {
  for (const change of [
    {},
    { language: 'fr' },
    { language: 'pl', ownerId: 'bob' },
    { language: 'ar', pet: null },
    { language: 'pl', board: { key: 'chess:theme', value: 'ocean' } },
    { board: { key: 'chess:theme', value: 'url(image)' } },
    { board: { key: 'chess:theme', value: 'emerald' }, ownerId: 'bob' },
    { board: { key: 'chess:pieces', value: 'a'.repeat(65) } },
    { board: { key: 'chess:other', value: 'carved' } },
    { board: { key: 'chess:premoves', value: 'maybe' } },
    { board: { key: 'chess:last-move', value: 'on', ownerId: 'bob' } },
    { board: { key: 'sound:volume', value: '101' } },
    { board: { key: 'sound:volume', value: '-1' } },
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

function ownerQuery(
  db: ReturnType<typeof SqlClientImplEmulatesSqlite.open>,
  widths?: number[][]
): QueryCtx {
  return {
    db: attachRequestReadScope({
      query: async (q) => {
        const rows = await db.query(sql<Record<string, unknown>>`${q}`);
        widths?.push(rows.map((row) => Object.keys(row).length));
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
}

const SAVED_CHOICES = {
  'chess:theme': 'emerald',
  'chess:confirmation': 'always',
  'chess:pieces': 'high-contrast',
  'tiles:theme': 'plain',
  'chess:premoves': 'on',
  'chess:legal-moves': 'off',
  'chess:last-move': 'off',
  'sound:muted': 'on',
  'sound:volume': '25',
};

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
    const ctx = ownerQuery(db, widths);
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
    expect(widths).toEqual([[34, 34]]);
  } finally {
    await db.disconnect();
  }
});

async function saveBoardChoices(
  ctx: Parameters<typeof updateProfileAppearanceMutation.run>[0]
) {
  for (const [key, value] of [
    ['chess:theme', 'ocean'],
    ['chess:confirmation', 'always'],
    ['chess:pieces', 'high-contrast'],
    ['chess:theme', 'emerald'],
    ['tiles:theme', 'plain'],
    ['chess:premoves', 'on'],
    ['chess:legal-moves', 'off'],
    ['chess:last-move', 'off'],
    ['sound:muted', 'on'],
    ['sound:volume', '0'],
    ['sound:volume', '25'],
  ] as const) {
    const edit = { board: { key, value } };
    expect(
      (await parseStandardSchema(updateProfileAppearanceMutation.args, edit)).ok
    ).toBe(true);
    await updateProfileAppearanceMutation.run(ctx, edit);
  }
}

async function savePresets(
  mutation: Parameters<typeof updateProfileDetailsMutation.run>[0]
) {
  for (const [game, preset] of [
    ['tiles', '1+0'],
    ['race', 'chill'],
    ['tiles', '5+3'],
  ] as const) {
    await updateProfileDetailsMutation.run(mutation, {
      setupPreset: { game, preset },
    });
  }
}

async function checkBatch(ctx: QueryCtx) {
  const queries = [ownProfile, ownProfileDetails, ownPrivacySettings];
  const read = async () => ({
    profile: await ownProfile.run(ctx, {}),
    details: await ownProfileDetails.run(ctx, {}),
    privacy: await ownPrivacySettings.run(ctx, {}),
  });
  const standalone = await read();
  requestReadSharing.setBatchQueryNames(
    ctx.db,
    new Set(queries.map((query) => query.name))
  );
  const together = await read();
  expect(together).toEqual(standalone);
  return together.details;
}

function expectSavedAppearance(row: Record<string, unknown> | undefined) {
  expect(row?.['languages']).toBe('{"ui":"pl"}');
  expect(JSON.parse(String(row?.['profile_theme']))).toEqual(SAVED_CHOICES);
  expect(savedProfileAppearance(row)).toEqual({
    showBadge: true,
    pet: { ...FIRST_PET, shared: true, name: 'Mochi' },
  });
}

test('only the owner syncs saved preferences, including when the profile reads are batched at startup', async () => {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  try {
    await reconcileSqliteSchema(db, registerTables(PROFILE_TABLES));
    await db.run(sql`
      INSERT INTO profile_details (id, owner_id, city, profile_pet, show_badge)
      VALUES ('alice', 'alice', 'Paris', ${JSON.stringify({ ...FIRST_PET, shared: true, name: 'Mochi' })}, TRUE)
    `);
    const ctx = ownerQuery(db);
    const mutation = {
      tx: db,
      env: {
        ...ctx.env,
        contentRules: shippedModerationRules().at(ctx.env.now().getTime()),
        createId: () => 'unused',
      },
    };
    await updateProfileAppearanceMutation.run(mutation, { language: 'pl' });
    await saveBoardChoices(mutation);
    await savePresets(mutation);
    await db.run(
      sql`INSERT INTO profile (id, username) VALUES ('alice', 'Alice')`
    );
    await db.run(
      sql`INSERT INTO profile_privacy_settings (id, owner_id, account_private) VALUES ('alice', 'alice', TRUE)`
    );
    const batched = await checkBatch(ctx);
    const presets = JSON.stringify({ race: 'chill', tiles: '5+3' });
    expect(batched['profile_details']?.[0]?.['setup_presets']).toBe(presets);
    const [local] = await db.query(profileDetailsByOwnerSql('alice'));
    expectSavedAppearance(batched['profile_details']?.[0]);
    expectSavedAppearance(local);
    const other = await ownProfileDetails.run(
      { ...ctx, env: { ...ctx.env, actorId: 'bob', accountId: 'bob' } },
      {}
    );
    expect(other['profile_details']).toEqual([]);
    await updateProfileAppearanceMutation.run(mutation, { pet: null });
    await updateProfileAppearanceMutation.run(mutation, { language: 'device' });
    const reset = await checkBatch(ownerQuery(db));
    expect(reset['profile_details']?.[0]).toMatchObject({
      languages: null,
      profile_theme: local?.['profile_theme'],
      setup_presets: presets,
    });
    expect(await db.query(profileDetailsByOwnerSql('alice'))).toMatchObject([
      {
        city: 'Paris',
        show_badge: 1,
        profile_pet: null,
        languages: null,
        profile_theme: local?.['profile_theme'],
      },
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
