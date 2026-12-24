import { expect, test } from 'bun:test';
import { prepareNamedFriend } from '@product/friends-harness/setup-friend-request';
import { scenarioAction } from '@product/test-world-harness/actor-ui';
import { signedInAccountOf } from '@product/test-world-harness/identity';
import { searchUsername } from '@product/search-harness/search-actions';
import {
  searchResultVisible,
  searchShowsNobody,
} from '@product/search-harness/search-ui-reads';
import sql from '@platform/sql-shared/sql';
import { openHarness } from './open-friends-harness';

const STAMP = '2026-10-01T00:00:00.000Z';

const seedPublicDetails = scenarioAction({
  name: 'peopleSearchForgiving.seedDetails',
  act: async (
    s,
    actorId: string,
    details: {
      readonly city: string;
      readonly region: string;
      readonly country: string;
      readonly playStyle: string;
      readonly locationVisibility: string;
    }
  ) => {
    const accountId = await signedInAccountOf(s, actorId);
    if (accountId === null) {
      throw new Error(`Expected ${actorId} to be signed in`);
    }
    const db = s.harness.serverSql.sqlClient;
    await db.run(sql`
      INSERT INTO profile_details (
        id, owner_id, city, region, country, play_style, created_at, updated_at
      ) VALUES (
        ${`det-${accountId}`}, ${accountId}, ${details.city}, ${details.region},
        ${details.country}, ${details.playStyle}, ${STAMP}, ${STAMP}
      )
      ON CONFLICT (owner_id) DO UPDATE SET
        city = EXCLUDED.city,
        region = EXCLUDED.region,
        country = EXCLUDED.country,
        play_style = EXCLUDED.play_style,
        deleted_at = NULL
    `);
    await db.run(sql`
      INSERT INTO profile_privacy_settings (
        id, owner_id, location_visibility, created_at, updated_at
      ) VALUES (
        ${`ps-${accountId}`}, ${accountId}, ${details.locationVisibility},
        ${STAMP}, ${STAMP}
      )
      ON CONFLICT (owner_id) DO UPDATE SET
        location_visibility = EXCLUDED.location_visibility,
        deleted_at = NULL
    `);
  },
});

test('people search finds users forgivingly by substring, @handle, typo, and public profile details while respecting hidden locations', async () => {
  await using s = await openHarness();
  await prepareNamedFriend(s, 'alice');
  await prepareNamedFriend(s, 'bjvouga');
  await prepareNamedFriend(s, 'charlie_hidden');

  await s.apply(seedPublicDetails, 'bjvouga', {
    city: 'Phoenix',
    region: 'Arizona',
    country: 'United States',
    playStyle: 'competitive',
    locationVisibility: 'city',
  });
  await s.apply(seedPublicDetails, 'charlie_hidden', {
    city: 'Denver',
    region: 'Colorado',
    country: 'United States',
    playStyle: 'casual',
    locationVisibility: 'nobody',
  });

  for (const query of [
    'vouga',
    '@bjvouga',
    'bjvoga',
    'Phoenix',
    'competitive',
  ]) {
    await s.apply(searchUsername, 'alice', query);
    expect(await s.read(searchResultVisible, 'alice', 'bjvouga')).toBe(true);
  }

  await s.apply(searchUsername, 'alice', 'Denver');
  expect(await s.read(searchShowsNobody, 'alice')).toBe(true);
}, 60_000);
