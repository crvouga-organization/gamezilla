import { expect, test } from 'bun:test';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { runResultQuery } from '@platform/sync-engine-server/run-result-query';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import type { QueryCtx } from '@platform/sync-engine-shared/queries-types';
import { parseStandardSchema } from '@platform/sync-engine-shared/standard-schema';
import { MEMBERSHIP_RULES_ACTIVE } from '@product/app-config-shared/client-config-keys';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { userProfileViewRunner } from '@product/friends-server/social-profile-runners';
import { FRIENDS_TABLES } from '@product/friends-shared/tables';
import { ruleOwnerKey } from '@product/permissions-shared/membership-rules';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { openConformanceDb } from '@product/permissions-shared/world';
import { ownProfileDetails } from '@product/profile-shared/own-profile-details-query';
import {
  DEFAULT_PROFILE_APPEARANCE,
  savedProfileAppearance,
} from '@product/profile-shared/profile-appearance';
import { profilesByIds } from '@product/profile-shared/profiles-by-ids-query';
import { userProfileView } from '@product/profile-shared/social-result-queries';
import { DEFAULT_SOCIAL_PRIVACY } from '@product/profile-shared/social-types';
import { PROFILE_TABLES } from '@product/profile-shared/tables';
import { updatePrivacySettingsMutation } from '@product/profile-shared/update-privacy-settings-mutation';
import {
  type UpdateProfileAppearanceInput,
  updateProfileAppearanceMutation,
} from '@product/profile-shared/update-profile-appearance-mutation';

const START = Date.parse('2026-12-01T12:00:00.000Z');
const EXPIRY = START + 60_000;
const LATER = START + 100 * 86_400_000;
const CUSTOM = { showMembershipBadge: true, profileTheme: 'twilight' } as const;

function actor(actorId: string, serverMs = START) {
  return {
    actorId,
    accountId: actorId,
    isAnon: false,
    deviceId: 'phone',
    now: () => new Date(START),
    serverNow: () => new Date(serverMs),
    createId: () => 'unused',
  };
}

function query(db: SqlClient, actorId: string, at = START): QueryCtx {
  return {
    db: { query: (q) => db.query(sql<Record<string, unknown>>`${q}`) },
    env: { ...actor(actorId), now: () => new Date(at) },
  };
}

async function world() {
  const db = await openConformanceDb([
    ...PROFILE_TABLES,
    ...FRIENDS_TABLES,
    ...BILLING_TABLES,
  ]);
  await db.run(sql`
    CREATE TABLE chess_multiplayer_games (
      id TEXT, outcome TEXT, winners TEXT, white_id TEXT, black_id TEXT,
      red_id TEXT, blue_id TEXT, deleted_at TEXT
    )
  `);
  await db.run(
    sql`CREATE TABLE game_finished_sessions AS SELECT * FROM chess_multiplayer_games`
  );
  await db.run(sql`
    INSERT INTO profile (id, username, created_at) VALUES ('alice', 'alice', ${new Date(START).toISOString()})
  `);
  return {
    db,
    save: (change: UpdateProfileAppearanceInput, at = START, owner = 'alice') =>
      updateProfileAppearanceMutation.run(
        { tx: db, env: actor(owner, at) },
        change
      ),
    async view(at = START, viewer = 'bob') {
      const response = await runResultQuery(
        { db, auth: query(db, viewer, at).env, nextCheckpoint: () => '1' },
        userProfileViewRunner,
        { params: { userId: 'alice' } }
      );
      if (!('result' in response)) throw new Error('Missing profile response');
      const view = response.result.value;
      const parsed = await parseStandardSchema(userProfileView.result, view);
      if (!parsed.ok) throw new Error('Invalid profile response');
      expect(view).toEqual(parsed.value);
      return parsed.value;
    },
    async [Symbol.asyncDispose]() {
      await db.disconnect();
    },
  };
}

async function subscribe(db: SqlClient, account: string) {
  await db.run(sql`
    INSERT INTO billing_subscriptions (
      id, account_id, status, confirmed_at, current_period_end, cancel_at_period_end,
      provider, provider_subscription_id, price_key
    ) VALUES (
      ${account}, ${account}, 'active', ${new Date(START).toISOString()},
      ${new Date(EXPIRY).toISOString()}, TRUE, 'test', 'private-reference', 'private-price'
    )
  `);
}

test('the owner opts in, a free viewer sees only permitted choices and expiry preserves the private preferences', async () => {
  await using w = await world();
  await subscribe(w.db, 'alice');
  expect(await w.view()).toMatchObject(DEFAULT_PROFILE_APPEARANCE);
  await w.save({ profileTheme: 'twilight' });
  expect(await w.view()).toMatchObject({
    showMembershipBadge: false,
    profileTheme: 'twilight',
  });
  await w.save({ showMembershipBadge: true });
  const shared = await w.view();
  expect(shared).toMatchObject(CUSTOM);
  expect(JSON.stringify(shared)).not.toContain('private-');
  expect(await w.view(START, 'alice')).toMatchObject(CUSTOM);
  expect(await w.view(LATER)).toMatchObject(DEFAULT_PROFILE_APPEARANCE);
  await expect(
    w.save({ profileTheme: 'aurora' }, LATER)
  ).rejects.toBeInstanceOf(MutationError);
  const alice = await ownProfileDetails.run(query(w.db, 'alice', LATER), {});
  expect(savedProfileAppearance(alice['profile_details']?.[0])).toEqual(CUSTOM);
  await w.save({ showMembershipBadge: false }, LATER);
  const withoutBadge = await ownProfileDetails.run(
    query(w.db, 'alice', LATER),
    {}
  );
  expect(savedProfileAppearance(withoutBadge['profile_details']?.[0])).toEqual({
    showMembershipBadge: false,
    profileTheme: 'twilight',
  });
  await w.save({ profileTheme: 'default' }, LATER);
  expect(await w.view()).toMatchObject(DEFAULT_PROFILE_APPEARANCE);
});

test('another account cannot enable or clear these choices and a private or blocked profile reveals neither', async () => {
  await using w = await world();
  await subscribe(w.db, 'alice');
  await w.save({ showMembershipBadge: true });
  await w.save({ profileTheme: 'twilight' });
  await expect(
    w.save({ showMembershipBadge: true }, START, 'bob')
  ).rejects.toBeInstanceOf(MutationError);
  await w.save({ profileTheme: 'default' }, START, 'bob');
  expect(await w.view()).toMatchObject(CUSTOM);
  const visitor = query(w.db, 'bob');
  const publicRows = await profilesByIds.run(visitor, { ids: ['alice'] });
  expect(publicRows['profile']?.[0]).not.toHaveProperty('profile_theme');
  expect(publicRows['profile']?.[0]).not.toHaveProperty(
    'show_membership_badge'
  );
  await updatePrivacySettingsMutation.run(
    { tx: w.db, env: actor('alice') },
    {
      ...DEFAULT_SOCIAL_PRIVACY,
      profileVisibility: 'friends',
    }
  );
  expect(await w.view()).toMatchObject({
    canViewProfile: false,
    ...DEFAULT_PROFILE_APPEARANCE,
  });
  await w.db.run(
    sql`INSERT INTO friends_friendships (id, user_low, user_high) VALUES ('both', 'alice', 'bob')`
  );
  expect(await w.view()).toMatchObject(CUSTOM);
  await w.db.run(
    sql`INSERT INTO friends_blocks (id, blocker_id, blocked_id) VALUES ('block', 'alice', 'bob')`
  );
  expect(await w.view()).toMatchObject({
    canViewProfile: false,
    ...DEFAULT_PROFILE_APPEARANCE,
  });
});

test('a theme-only grant cannot enable a badge, expires on server time and never borrows the viewer’s membership', async () => {
  await using w = await world();
  await subscribe(w.db, 'bob');
  const settings = {
    [PERMISSION.profileApplyTheme]: { value: true, expiresAtMs: EXPIRY },
  };
  await w.db.run(
    sql`INSERT INTO client_config (id, value) VALUES (${MEMBERSHIP_RULES_ACTIVE}, 'true')`
  );
  await w.db.run(sql`
    INSERT INTO permissions_rules (id, owner_id, revision, settings)
    VALUES (${ruleOwnerKey('alice')}, 'alice', 1, ${JSON.stringify(settings)})
  `);
  await w.save({ profileTheme: 'aurora' });
  await expect(w.save({ showMembershipBadge: true })).rejects.toBeInstanceOf(
    MutationError
  );
  expect(await w.view()).toMatchObject({
    profileTheme: 'aurora',
    showMembershipBadge: false,
  });
  expect(await w.view(EXPIRY)).toMatchObject(DEFAULT_PROFILE_APPEARANCE);
  await expect(
    w.save({ profileTheme: 'twilight' }, EXPIRY)
  ).rejects.toBeInstanceOf(MutationError);
  await w.save({ profileTheme: 'default' }, EXPIRY);
});
