import { expect, test } from 'bun:test';
import sql, { bulk, retypeSql } from '@platform/sql-shared/sql';
import type { QueryCtx } from '@platform/sync-engine-shared/queries-types';
import { isComputedResult } from '@platform/sync-engine-shared/result-query';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import {
  LOOSE_MATCH_PEOPLE,
  searchPeopleRunner,
} from '@product/friends-server/search-people-runner';
import { FRIENDS_TABLES } from '@product/friends-shared/tables';
import { storedText } from '@product/moderation-shared/user-written';
import { CASE_NOW_MS, identityFor } from '@product/permissions-shared/people';
import { openConformanceDb } from '@product/permissions-shared/world';
import { PROFILE_TABLES } from '@product/profile-shared/tables';
import {
  USER_SEARCH_RATE_LIMIT,
  USER_SEARCH_RATE_WINDOW_MS,
} from '@product/user-search-shared/user-search-types';

const STAMP = '2026-10-01T00:00:00.000Z';

async function openSearchDb() {
  return openConformanceDb([
    ...BILLING_TABLES,
    ...FRIENDS_TABLES,
    ...PROFILE_TABLES,
  ]);
}

type SearchDb = Awaited<ReturnType<typeof openSearchDb>>;

function queryDbOf(db: SearchDb): QueryCtx['db'] {
  return {
    query: (statement) =>
      db.query(retypeSql<Record<string, unknown>>(statement)),
  };
}

function makeCtx(
  db: SearchDb,
  actorId: string,
  now: () => Date = () => new Date(STAMP)
): QueryCtx {
  return {
    db: queryDbOf(db),
    env: {
      actorId,
      accountId: actorId,
      deviceId: `dev-${actorId}`,
      isAnon: false,
      now,
    },
  };
}

async function runSearch(
  db: SearchDb,
  actorId: string,
  query: string,
  now: () => Date = () => new Date(STAMP)
) {
  const raw = await searchPeopleRunner.run(makeCtx(db, actorId, now), {
    query,
  });
  return isComputedResult(raw) ? raw.value : raw;
}

type SeedUserInput = {
  readonly id: string;
  readonly username: string;
  readonly displayName?: string | null;
  readonly bio?: string | null;
  readonly city?: string | null;
  readonly region?: string | null;
  readonly country?: string | null;
  readonly streetAddress?: string | null;
  readonly postalCode?: string | null;
  readonly timezone?: string | null;
  readonly playStyle?: string | null;
  readonly accountPrivate?: boolean;
  readonly profileVisibility?: string;
  readonly locationVisibility?: string;
  readonly discoverableInSearch?: boolean;
};

async function seedDetailsRow(db: SearchDb, user: SeedUserInput) {
  await db.run(sql`
    INSERT INTO profile_details (
      id, owner_id, display_name, bio, street_address, city, region,
      postal_code, country, timezone, play_style, created_at, updated_at
    ) VALUES (
      ${`det-${user.id}`}, ${user.id}, ${user.displayName ?? null},
      ${user.bio ?? null}, ${user.streetAddress ?? null}, ${user.city ?? null},
      ${user.region ?? null}, ${user.postalCode ?? null},
      ${user.country ?? null}, ${user.timezone ?? null},
      ${user.playStyle ?? null}, ${STAMP}, ${STAMP}
    )
  `);
}

async function seedPrivacyRow(db: SearchDb, user: SeedUserInput) {
  await db.run(sql`
    INSERT INTO profile_privacy_settings (
      id, owner_id, account_private, profile_visibility, location_visibility,
      discoverable_in_search, created_at, updated_at
    ) VALUES (
      ${`ps-${user.id}`}, ${user.id}, ${user.accountPrivate ?? false},
      ${user.profileVisibility ?? 'everyone'},
      ${user.locationVisibility ?? 'nobody'},
      ${user.discoverableInSearch ?? true}, ${STAMP}, ${STAMP}
    )
  `);
}

async function seedUser(db: SearchDb, user: SeedUserInput) {
  await db.run(sql`
    INSERT INTO profile (id, username, username_norm, created_at, updated_at)
    VALUES (${user.id}, ${user.username}, ${user.username.toLowerCase()}, ${STAMP}, ${STAMP})
  `);
  await seedDetailsRow(db, user);
  await seedPrivacyRow(db, user);
}

async function seedPublicDirectory(db: SearchDb) {
  await seedUser(db, { id: 'viewer', username: 'crvouga' });
  await seedUser(db, {
    id: '80a4bc89-9e0c-40e5-a87b-d0b8213e63b5',
    username: 'bjvouga',
    displayName: 'Ben Vouga',
    bio: 'Enjoys weekend chess',
    city: 'Phoenix',
    region: 'Arizona',
    country: 'United States',
    streetAddress: '742 Evergreen Terrace',
    postalCode: '85001',
    timezone: 'America/Phoenix',
    playStyle: 'competitive',
    locationVisibility: 'city',
  });
  await seedUser(db, {
    id: 'u-alice',
    username: 'alice_smith',
    city: 'San Francisco',
    region: 'California',
    country: 'United States',
    playStyle: 'casual',
    locationVisibility: 'city',
  });
}

async function foundUsernames(db: SearchDb, query: string) {
  const result = await runSearch(db, 'viewer', query);
  return result.results.map((row) => storedText(row.username));
}

test('searchPeopleRunner finds users forgivingly by substring, @handle, separators, and typos', async () => {
  const db = await openSearchDb();
  try {
    await seedPublicDirectory(db);
    const bySubstring = await runSearch(db, 'viewer', 'vouga');
    expect(bySubstring.results.map((r) => storedText(r.username))).toEqual([
      'bjvouga',
    ]);
    expect(storedText(bySubstring.results[0]?.locationLabel)).toBe(
      'Phoenix, Arizona, United States'
    );
    expect(bySubstring.results[0]?.playStyle).toBe('competitive');

    for (const q of ['@bjvouga', 'bj vouga', 'bjvoga', 'bjvuoga']) {
      expect(await foundUsernames(db, q)).toEqual(['bjvouga']);
    }
    expect(await foundUsernames(db, 'alicesmith')).toEqual(['alice_smith']);
  } finally {
    await db.disconnect();
  }
});

test('searchPeopleRunner finds anyone by the start of a name, and looks inside the names of the newest people only', async () => {
  const db = await openSearchDb();
  try {
    await seedUser(db, { id: 'viewer', username: 'crvouga' });
    await seedUser(db, {
      id: 'a-early',
      username: 'zorblatt',
      displayName: 'Quentin Early',
    });
    const newer = Array.from(
      { length: LOOSE_MATCH_PEOPLE },
      (_, i) => `b-${String(i)}`
    );
    await db.run(sql`
      INSERT INTO profile (id, username, username_norm, created_at, updated_at)
      VALUES ${bulk(newer.map((id) => [id, id, id, STAMP, STAMP]))}`);
    await db.run(sql`
      INSERT INTO profile_details (id, owner_id, created_at, updated_at)
      VALUES ${bulk(newer.map((id) => [`det-${id}`, id, STAMP, STAMP]))}`);
    expect(await foundUsernames(db, 'zorb')).toEqual(['zorblatt']);
    expect(await foundUsernames(db, 'quentin')).toEqual(['zorblatt']);
    expect(await foundUsernames(db, 'blatt')).toEqual([]);
  } finally {
    await db.disconnect();
  }
});

test('searchPeopleRunner finds users by public profile details and userId without leaking private fields', async () => {
  const db = await openSearchDb();
  try {
    await seedPublicDirectory(db);
    for (const q of [
      'Ben Vouga',
      'Phoenix',
      'pheonix',
      'Arizona',
      'competitive',
      'weekend chess',
      '80a4bc89',
    ]) {
      expect(await foundUsernames(db, q)).toEqual(['bjvouga']);
    }
    expect(await foundUsernames(db, 'alice francisco')).toEqual([
      'alice_smith',
    ]);
    expect(await foundUsernames(db, 'Evergreen')).toEqual([]);
    expect(await foundUsernames(db, '85001')).toEqual([]);
  } finally {
    await db.disconnect();
  }
});

async function seedPrivacyCases(db: SearchDb) {
  await seedUser(db, { id: 'viewer', username: 'viewer' });
  await seedUser(db, {
    id: 'hidden-loc',
    username: 'hiddenloc',
    city: 'Denver',
    region: 'Colorado',
    country: 'United States',
    locationVisibility: 'nobody',
  });
  await seedUser(db, {
    id: 'country-only',
    username: 'countryonly',
    city: 'Austin',
    region: 'Texas',
    country: 'Canada',
    locationVisibility: 'country',
  });
  await seedUser(db, {
    id: 'private-user',
    username: 'privateuser',
    displayName: 'Secret Name',
    city: 'Portland',
    playStyle: 'learner',
    accountPrivate: true,
    locationVisibility: 'city',
  });
  await seedUser(db, {
    id: 'undiscoverable',
    username: 'undiscoverable',
    city: 'Miami',
    locationVisibility: 'city',
    discoverableInSearch: false,
  });
  await seedUser(db, {
    id: 'blocked-me',
    username: 'blockedme',
    city: 'Boston',
    locationVisibility: 'city',
  });
  await seedUser(db, {
    id: 'i-blocked',
    username: 'iblocked',
    city: 'Seattle',
    locationVisibility: 'city',
  });
  await db.run(sql`
    INSERT INTO friends_blocks (id, blocker_id, blocked_id, created_at, updated_at)
    VALUES
      ('b1', 'blocked-me', 'viewer', ${STAMP}, ${STAMP}),
      ('b2', 'viewer', 'i-blocked', ${STAMP}, ${STAMP})
  `);
}

test('searchPeopleRunner enforces location visibility and private account boundaries', async () => {
  const db = await openSearchDb();
  try {
    await seedPrivacyCases(db);
    for (const hidden of [
      'Denver',
      'Colorado',
      'Austin',
      'Texas',
      'Portland',
      'Secret Name',
      'learner',
    ]) {
      expect((await runSearch(db, 'viewer', hidden)).results).toEqual([]);
    }
    const byCountry = await runSearch(db, 'viewer', 'Canada');
    expect(byCountry.results.map((r) => r.userId)).toEqual(['country-only']);
    expect(storedText(byCountry.results[0]?.locationLabel)).toBe('Canada');

    const privateByHandle = await runSearch(db, 'viewer', 'privateuser');
    expect(privateByHandle.results.map((r) => r.userId)).toEqual([
      'private-user',
    ]);
    expect(privateByHandle.results[0]?.locationLabel).toBeNull();
    expect(privateByHandle.results[0]?.playStyle).toBeNull();
  } finally {
    await db.disconnect();
  }
});

test('searchPeopleRunner enforces discoverability, blocks, and friend access', async () => {
  const db = await openSearchDb();
  try {
    await seedPrivacyCases(db);
    for (const hidden of [
      'undiscoverable',
      'Miami',
      'blockedme',
      'Boston',
      'Seattle',
    ]) {
      expect((await runSearch(db, 'viewer', hidden)).results).toEqual([]);
    }
    const blockedByMe = await runSearch(db, 'viewer', 'iblocked');
    expect(blockedByMe.results.map((r) => r.userId)).toEqual(['i-blocked']);
    expect(blockedByMe.results[0]?.locationLabel).toBeNull();

    await db.run(sql`
      INSERT INTO friends_friendships (id, user_low, user_high, created_at, updated_at)
      VALUES
        ('f1', 'private-user', 'viewer', ${STAMP}, ${STAMP}),
        ('f2', 'undiscoverable', 'viewer', ${STAMP}, ${STAMP})
    `);
    expect(
      (await runSearch(db, 'viewer', 'Portland')).results.map((r) => r.userId)
    ).toEqual(['private-user']);
    expect(
      (await runSearch(db, 'viewer', 'Miami')).results.map((r) => r.userId)
    ).toEqual(['undiscoverable']);
  } finally {
    await db.disconnect();
  }
});

test('searchPeopleRunner still finds a person the viewer blocked when that person blocks back', async () => {
  const db = await openSearchDb();
  try {
    await seedPrivacyCases(db);
    await db.run(sql`
      INSERT INTO friends_blocks (id, blocker_id, blocked_id, created_at, updated_at)
      VALUES ('b3', 'i-blocked', 'viewer', ${STAMP}, ${STAMP})
    `);
    const [found, ...others] = (await runSearch(db, 'viewer', 'iblocked'))
      .results;
    expect(others).toEqual([]);
    expect(found?.userId).toBe('i-blocked');
    expect(found?.locationLabel).toBeNull();
    expect((await runSearch(db, 'viewer', 'Seattle')).results).toEqual([]);

    await db.run(
      sql`UPDATE friends_blocks SET deleted_at = ${STAMP} WHERE id = 'b2'`
    );
    expect((await runSearch(db, 'viewer', 'iblocked')).results).toEqual([]);
  } finally {
    await db.disconnect();
  }
});

test('searchPeopleRunner enforces people:search authorization and per-user rate limit', async () => {
  const db = await openSearchDb();
  try {
    const authorize = searchPeopleRunner.authorize;
    expect(authorize).toBeDefined();
    if (authorize !== undefined) {
      const check = (who: 'guest' | 'account without a subscription') =>
        authorize(
          {
            db: queryDbOf(db),
            env: {
              ...identityFor(who),
              deviceId: 'dev',
              now: () => new Date(CASE_NOW_MS),
            },
          },
          { query: 'a' }
        );
      expect(await check('guest')).toBe(false);
      expect(await check('account without a subscription')).toBe(true);
    }

    let nowMs = 1_700_000_000_000;
    const now = () => new Date(nowMs);
    for (let i = 0; i < USER_SEARCH_RATE_LIMIT; i += 1) {
      await runSearch(db, 'viewer-rl', `query${String(i)}`, now);
    }
    await expect(runSearch(db, 'viewer-rl', 'overlimit', now)).rejects.toThrow(
      'Too many searches'
    );
    await runSearch(db, 'viewer-rl', 'query0', now);
    nowMs += USER_SEARCH_RATE_WINDOW_MS;
    await runSearch(db, 'viewer-rl', 'overlimit', now);
  } finally {
    await db.disconnect();
  }
});
