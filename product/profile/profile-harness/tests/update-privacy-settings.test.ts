import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import { parseStandardSchema } from '@platform/sync-engine-shared/standard-schema';
import { ClientConfigKey } from '@product/app-config-shared/client-config-keys';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { authorizeAppMutation } from '@product/permissions-shared/authorize-app-mutation';
import { CASE_NOW_MS } from '@product/permissions-shared/people';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { DEFAULT_PERMISSION_POLICY } from '@product/permissions-shared/permission-policy';
import {
  mutationEnvFor,
  openConformanceDb,
} from '@product/permissions-shared/world';
import { privacySettingsByOwnerSql } from '@product/profile-shared/social-row-sql';
import { DEFAULT_SOCIAL_PRIVACY } from '@product/profile-shared/social-types';
import { PROFILE_TABLES } from '@product/profile-shared/tables';
import {
  type UpdatePrivacySettingsInput,
  updatePrivacySettingsMutation,
} from '@product/profile-shared/update-privacy-settings-mutation';

const owner = mutationEnvFor('account without a subscription', CASE_NOW_MS);
const guest = mutationEnvFor('guest', CASE_NOW_MS);

async function privacyWorld() {
  const tx = await openConformanceDb([...PROFILE_TABLES, ...BILLING_TABLES]);
  return {
    tx,
    async save(input: UpdatePrivacySettingsInput, env = owner) {
      const parsed = await parseStandardSchema(
        updatePrivacySettingsMutation.args,
        input
      );
      if (!parsed.ok) throw new Error('Invalid privacy change');
      await authorizeAppMutation({
        name: updatePrivacySettingsMutation.name,
        args: parsed.value,
        tx,
        env,
        serverNow: env.now,
      });
      await updatePrivacySettingsMutation.run({ tx, env }, parsed.value);
    },
    read: (env = owner) => tx.query(privacySettingsByOwnerSql(env.actorId)),
    [Symbol.asyncDispose]: () => tx.disconnect(),
  };
}

test('a first field edit gets the defaults and later explicit choices can widen access', async () => {
  await using w = await privacyWorld();
  await w.save({ discoverableInSearch: false });
  expect(await w.read()).toEqual([
    {
      id: owner.actorId,
      owner_id: owner.actorId,
      account_private: 0,
      profile_visibility: 'everyone',
      location_visibility: 'nobody',
      activity_visibility: 'everyone',
      friends_visibility: 'everyone',
      matches_visibility: 'everyone',
      stats_visibility: 'everyone',
      presence_visibility: 'everyone',
      friend_requests_policy: 'everyone',
      space_invites_policy: 'everyone',
      discoverable_in_search: 0,
      discoverable_in_recommendations: 1,
    },
  ]);
  await w.save({ accountPrivate: true });
  await w.save({ accountPrivate: false });
  await w.save({ locationVisibility: 'country' });
  expect(await w.read()).toMatchObject([
    {
      account_private: 0,
      discoverable_in_search: 0,
      location_visibility: 'country',
    },
  ]);
});

test('edits from the same screen preserve private mode, search and unrelated choices', async () => {
  await using w = await privacyWorld();
  await w.save({
    ...DEFAULT_SOCIAL_PRIVACY,
    locationVisibility: 'region',
    statsVisibility: 'nobody',
    friendRequestsPolicy: 'friends_of_friends',
    discoverableInRecommendations: false,
  });
  await w.save({ accountPrivate: true });
  await w.save({ discoverableInSearch: false });
  expect(await w.read()).toMatchObject([
    {
      account_private: 1,
      discoverable_in_search: 0,
      location_visibility: 'region',
      stats_visibility: 'nobody',
      friend_requests_policy: 'friends_of_friends',
      discoverable_in_recommendations: 0,
    },
  ]);
});

test('older queued snapshots cannot publish the account again', async () => {
  await using w = await privacyWorld();
  await w.save({
    ...DEFAULT_SOCIAL_PRIVACY,
    accountPrivate: true,
    locationVisibility: 'country',
    activityVisibility: 'friends',
    friendRequestsPolicy: 'friends_of_friends',
    discoverableInRecommendations: false,
  });
  await w.save({
    ...DEFAULT_SOCIAL_PRIVACY,
    locationVisibility: 'city',
    discoverableInSearch: false,
    spaceInvitesPolicy: 'nobody',
  });
  expect(await w.read()).toMatchObject([
    {
      account_private: 1,
      discoverable_in_search: 0,
      discoverable_in_recommendations: 0,
      location_visibility: 'country',
      activity_visibility: 'friends',
      friend_requests_policy: 'friends_of_friends',
      space_invites_policy: 'nobody',
    },
  ]);
});

test('changes cannot be empty, malformed or target another owner', async () => {
  for (const input of [
    {},
    { accountPrivate: undefined },
    { accountPrivate: true, ownerId: guest.actorId },
    { ...DEFAULT_SOCIAL_PRIVACY, ownerId: guest.actorId },
    { accountPrivate: true, actorId: guest.actorId },
    { accountPrivate: 'false' },
    { locationVisibility: 'everyone' },
    { friendRequestsPolicy: 'friends' },
  ]) {
    expect(
      (await parseStandardSchema(updatePrivacySettingsMutation.args, input)).ok
    ).toBe(false);
  }
});

test('the profile edit grant applies to the actor alone and a restriction blocks both payloads', async () => {
  await using w = await privacyWorld();
  await w.save({ accountPrivate: true });
  await w.save({ accountPrivate: false }, guest);
  expect(await w.read(guest)).toMatchObject([{ account_private: 0 }]);
  const policy = {
    ...DEFAULT_PERMISSION_POLICY,
    restrictions: {
      ...DEFAULT_PERMISSION_POLICY.restrictions,
      noEdits: {
        when: 'always',
        deny: [PERMISSION.profileEdit],
        reason: 'restricted',
      },
    },
  };
  await w.tx.run(sql`INSERT INTO client_config (id, value)
    VALUES (${ClientConfigKey.permissionPolicy}, ${JSON.stringify(policy)})`);
  for (const change of [{ accountPrivate: false }, DEFAULT_SOCIAL_PRIVACY]) {
    await expect(w.save(change)).rejects.toMatchObject({ code: 'restricted' });
  }
  expect(await w.read()).toMatchObject([{ account_private: 1 }]);
});

test('privacy edits do not restore a withdrawn account’s settings', async () => {
  await using w = await privacyWorld();
  await w.save({ accountPrivate: true });
  await w.tx.run(sql`UPDATE profile_privacy_settings SET deleted_at = ${owner.now().toISOString()}
    WHERE owner_id = ${owner.actorId}`);
  await w.save({ discoverableInSearch: false });
  expect(await w.read()).toEqual([]);
});
