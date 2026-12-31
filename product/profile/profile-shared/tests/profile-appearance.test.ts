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
import { profileDetailsByOwnerSql } from '@product/profile-shared/social-row-sql';
import { PROFILE_TABLES } from '@product/profile-shared/tables';
import { updateProfileAppearanceMutation } from '@product/profile-shared/update-profile-appearance-mutation';
import { updateProfileDetailsMutation } from '@product/profile-shared/update-profile-details-mutation';

test('only one approved choice may be changed and callers cannot supply an owner', async () => {
  for (const change of [
    {},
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

test('a confirmation change cannot replace profile fields or write another owner', async () => {
  for (const input of [
    { moveConfirmation: 'invalid' },
    { moveConfirmation: 'always', ownerId: 'bob' },
    { moveConfirmation: 'never', city: 'Paris' },
  ]) {
    expect(
      (await parseStandardSchema(updateProfileDetailsMutation.args, input)).ok
    ).toBe(false);
  }
});

async function checkBatchedProfile(
  db: ReturnType<typeof SqlClientImplEmulatesSqlite.open>,
  env: QueryCtx['env']
) {
  let reads = 0;
  const ctx: QueryCtx = {
    db: attachRequestReadScope({
      query: (q) => {
        reads++;
        return db.query(sql<Record<string, unknown>>`${q}`);
      },
    }),
    env,
  };
  await db.run(
    sql`INSERT INTO profile (id, username) VALUES ('alice', 'Alice')`
  );
  await db.run(
    sql`INSERT INTO profile_privacy_settings (id, owner_id, account_private) VALUES ('alice', 'alice', TRUE)`
  );
  const single: QueryCtx = { env: ctx.env, db: { query: ctx.db.query } };
  const standalone = await ownProfileDetails.run(single, {});
  const profile = await ownProfile.run(single, {});
  const privacy = await ownPrivacySettings.run(single, {});
  expect(reads).toBe(3);
  reads = 0;
  requestReadSharing.setBatchQueryNames(
    ctx.db,
    new Set(['ownProfile', 'ownProfileDetails', 'ownPrivacySettings'])
  );
  const [batched, batchedProfile, batchedPrivacy] = await Promise.all([
    ownProfileDetails.run(ctx, {}),
    ownProfile.run(ctx, {}),
    ownPrivacySettings.run(ctx, {}),
  ]);
  expect(reads).toBe(1);
  expect(batched).toEqual(standalone);
  expect(batchedProfile).toEqual(profile);
  expect(batchedPrivacy).toEqual(privacy);
  return { batched, ctx };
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
    const env = {
      actorId: 'alice',
      deviceId: 'phone',
      accountId: 'alice',
      isAnon: false,
      now: () => new Date('2026-12-01T12:00:00.000Z'),
    };
    const mutation = {
      tx: db,
      env: {
        ...env,
        contentRules: shippedModerationRules().at(env.now().getTime()),
        createId: () => 'unused',
      },
    };
    await updateProfileDetailsMutation.run(mutation, {
      moveConfirmation: 'always',
    });
    const { batched, ctx } = await checkBatchedProfile(db, env);
    const [local] = await db.query(profileDetailsByOwnerSql('alice'));
    for (const row of [batched['profile_details']?.[0], local]) {
      expect(row).toMatchObject({ move_confirmation: 'always', city: 'Paris' });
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
    expect(await db.query(profileDetailsByOwnerSql('alice'))).toMatchObject([
      { city: 'Paris', show_badge: 1, profile_pet: null },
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
