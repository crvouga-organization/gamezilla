import '@product/test-world-harness/preload';
import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import {
  confirmDeletion,
  requestExport,
} from '@product/account-privacy-harness/privacy-actions';
import { downloadedExport } from '@product/account-privacy-harness/privacy-reads';
import {
  completeExport,
  privacyTimePasses,
} from '@product/account-privacy-harness/retention-jobs';
import { startSpace } from '@product/spaces-harness/space-actions';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import type { ProductHarness } from '@product/test-world-harness/harness';
import {
  actorLocalSql,
  localAccountIdOf,
  signedInAccountOf,
} from '@product/test-world-harness/identity';
import { aMemberArrives, openMeteredApp } from './action-meter';

type IdRow = { readonly id: string };

async function seedOtherCategories(world: ProductHarness, owner: string) {
  const db = world.harness.serverSql.sqlClient;
  await db.run(
    sql`INSERT INTO profile_activity_posts (id,author_id,body,kind,visibility) VALUES (${'post'},${owner},${'private-note'},${'text'},${'friends'})`
  );
  await db.run(
    sql`INSERT INTO friends_blocks (id,blocker_id,blocked_id) VALUES (${'block'},${owner},${'blocked-person'})`
  );
  await db.run(
    sql`INSERT INTO notifications (id,user_id,title) VALUES (${'notice'},${owner},${'private-notice'})`
  );
  await db.run(
    sql`INSERT INTO notifications_push_devices (id,user_id,device_id,endpoint,message_secret,quiet_zone) VALUES (${'push'},${owner},${'device'},${'https://push.invalid'},${'fixture-only'},${'America/Phoenix'})`
  );
  await db.run(
    sql`INSERT INTO chess_puzzle_interactions (id,owner_id,puzzle_id) VALUES (${'puzzle'},${owner},${'private-puzzle'})`
  );
  await db.run(
    sql`INSERT INTO chess_multiplayer_ratings (id,owner_id,rating,speed) VALUES (${'rating'},${owner},${1543},${'blitz'})`
  );
  await db.run(
    sql`INSERT INTO billing_cancellation_feedback (id,account_id,comment) VALUES (${'cancel'},${owner},${'private-comment'})`
  );
  await db.run(
    sql`INSERT INTO permissions_quota_ledger (id,owner_id,quota,amount) VALUES (${'usage'},${owner},${'test-usage'},${1})`
  );
  expect(
    await db.query(
      sql<IdRow>`SELECT id FROM population_live_sessions WHERE account_id = ${owner}`
    )
  ).toHaveLength(1);
}

async function seed(world: ProductHarness, owner: string) {
  const db = world.harness.serverSql.sqlClient;
  const [space] = await db.query(
    sql<{
      id: string;
    }>`SELECT id FROM spaces WHERE host_account_id = ${owner} OR host_member_id = ${owner} OR host_id = ${owner}`
  );
  const id = present(space, 'a hosted space').id;
  const state = await world.harness.roomNode.services.read('space:' + id);
  const serialized = JSON.stringify(state);
  expect(serialized).toContain(owner);
  await world.harness.server.blob.put(
    'rooms/space/' + id + '.json',
    new TextEncoder().encode(serialized),
    'application/json'
  );
  await db.run(
    sql`INSERT INTO profile_privacy_settings (id,owner_id,account_private,location_visibility) VALUES (${owner},${owner},${true},${'city'})`
  );
  await db.run(sql`INSERT INTO profile_activity_reactions (id,user_id,target_owner_id,target_key,emoji) VALUES
 (${'sent'},${owner},${'bob'},${'on-bob'},${'⭐'}),
 (${'received'},${'bob'},${owner},${'on-alice'},${'👍'}),
 (${'unrelated'},${'bob'},${'carol'},${'on-carol'},${'🎈'})`);
  await db.run(sql`INSERT INTO spaces_users (id,space_id,user_id,created_by_account_id,joined,participation_revision)
    VALUES (${'invite'},${id},${'bob'},${owner},${false},${0})`);
  return id;
}

async function checkErasure(db: SqlClient, owner: string) {
  expect(
    await db.query(
      sql<IdRow>`SELECT id FROM profile_activity_posts WHERE id = ${'post'} AND (author_id IS NOT NULL OR body <> ${''} OR visibility IS NOT NULL OR kind IS NOT NULL)`
    )
  ).toEqual([]);
  expect(
    await db.query(
      sql<IdRow>`SELECT id FROM friends_blocks WHERE blocker_id = ${owner} OR blocked_id = ${'blocked-person'}`
    )
  ).toEqual([]);
  expect(
    await db.query(
      sql<IdRow>`SELECT id FROM notifications WHERE user_id = ${owner} OR title = ${'private-notice'}`
    )
  ).toEqual([]);
  expect(
    await db.query(
      sql<IdRow>`SELECT id FROM notifications_push_devices WHERE id = ${'push'} AND (user_id IS NOT NULL OR device_id IS NOT NULL OR endpoint IS NOT NULL OR message_secret IS NOT NULL OR quiet_zone IS NOT NULL)`
    )
  ).toEqual([]);
  expect(
    await db.query(
      sql<IdRow>`SELECT id FROM chess_puzzle_interactions WHERE owner_id = ${owner} OR puzzle_id = ${'private-puzzle'}`
    )
  ).toEqual([]);
  expect(
    await db.query(
      sql<IdRow>`SELECT id FROM chess_multiplayer_ratings WHERE owner_id = ${owner}`
    )
  ).toEqual([]);
  expect(
    await db.query(
      sql<IdRow>`SELECT id FROM billing_cancellation_feedback WHERE account_id = ${owner} OR comment = ${'private-comment'}`
    )
  ).toEqual([]);
  expect(
    await db.query(
      sql<IdRow>`SELECT id FROM permissions_quota_ledger WHERE owner_id = ${owner}`
    )
  ).toEqual([]);
  expect(
    await db.query(
      sql<IdRow>`SELECT id FROM profile_activity_reactions WHERE user_id IS NOT NULL OR target_owner_id IS NOT NULL OR target_key IS NOT NULL OR emoji IS NOT NULL`
    )
  ).toEqual([{ id: 'unrelated' }]);
  expect(
    await db.query(
      sql<IdRow>`SELECT id FROM profile_privacy_settings WHERE id = ${owner} AND (account_private IS NOT NULL OR location_visibility IS NOT NULL)`
    )
  ).toEqual([]);
}

async function checkSignOut(world: ProductHarness, owner: string) {
  expect(await signedInAccountOf(world, 'alice')).toBeNull();
  expect(await localAccountIdOf(world, 'alice')).toBeNull();
  const local = actorLocalSql(world, 'alice');
  if (local !== null) {
    expect(
      await local.query(
        sql<IdRow>`SELECT id FROM profile_account_privacy WHERE owner_id = ${owner} AND (export_detail IS NOT NULL OR export_summary IS NOT NULL)`
      )
    ).toEqual([]);
  }
}

function checkExport(detail: string) {
  for (const item of [
    'on-bob',
    'private-note',
    'blocked-person',
    'private-notice',
    'private-puzzle',
    '1543',
    'private-comment',
    'test-usage',
  ])
    expect(detail).toContain(item);
  expect(detail).not.toContain('fixture-only');
  expect(detail).not.toContain('on-alice');
  expect(detail).not.toContain('on-carol');
}

test('deleting a signed-in player clears the connected device, database, live and kept rooms and export', async () => {
  await using app = await openMeteredApp();
  const { s } = app;
  await aMemberArrives(app, 'alice');
  const owner = present(
    await s.read(signedInAccountOf, 'alice'),
    'a signed-in player'
  );
  expect(await s.read(localAccountIdOf, 'alice')).toBe(owner);
  await s.apply(startSpace, 'alice');
  present(await s.read(readSpaceLink, 'alice'), 'a shared space link');
  const id = await s.read(seed, owner);
  await s.read(seedOtherCategories, owner);
  await s.apply(requestExport, 'alice');
  await s.apply(completeExport, 'alice');
  const detail = present(
    await s.read(downloadedExport, 'alice'),
    'a local export'
  ).export_detail;
  checkExport(present(detail, 'personal data'));
  const key = 'privacy/exports/' + owner + '.json';
  expect(await s.read((w) => w.harness.server.blob.head(key))).toBe(false);
  await s.apply(confirmDeletion, 'alice');
  await s.read(checkSignOut, owner);
  await s.apply(privacyTimePasses, 30 * 86_400_000);
  await s.read(checkSignOut, owner);
  await s.read(async ({ harness }) => {
    const db = harness.serverSql.sqlClient;
    expect(await harness.server.blob.head(key)).toBe(false);
    const kept = present(
      await harness.server.blob.get('rooms/space/' + id + '.json'),
      'shared history'
    );
    expect(await new Response(kept.body).text()).not.toContain(owner);
    expect(
      JSON.stringify(await harness.roomNode.services.read('space:' + id))
    ).not.toContain(owner);
    expect(
      await db.query(
        sql<IdRow>`SELECT id FROM profile_account_privacy WHERE owner_id = ${owner} AND erased_at IS NOT NULL AND export_summary IS NULL AND export_detail IS NULL`
      )
    ).toHaveLength(1);
    expect(
      await db.query(
        sql<IdRow>`SELECT id FROM auth_external_accounts WHERE user_id = ${owner} AND (metadata IS NOT NULL OR external_id IS NOT NULL)`
      )
    ).toEqual([]);
    expect(
      await db.query(
        sql<IdRow>`SELECT id FROM population_live_sessions WHERE account_id = ${owner}`
      )
    ).toEqual([]);
    expect(
      await db.query(
        sql<IdRow>`SELECT id FROM spaces_users WHERE user_id = ${'bob'} AND created_by_account_id IS NULL`
      )
    ).toEqual([{ id: 'invite' }]);
    await checkErasure(db, owner);
  });
}, 30000);

test('a failed replacement does not strand the previous export in object storage', async () => {
  await using app = await openMeteredApp();
  const { s } = app;
  await aMemberArrives(app, 'alice');
  const owner = present(
    await s.read(signedInAccountOf, 'alice'),
    'a signed-in player'
  );
  const key = 'privacy/exports/' + owner + '.json';
  await s.apply(requestExport, 'alice');
  await s.apply(completeExport, 'alice');
  expect(await s.read((w) => w.harness.server.blob.head(key))).toBe(false);
  await s.read((w) =>
    w.harness.server.blob.put(
      key,
      new TextEncoder().encode('{}'),
      'application/json'
    )
  );
  expect(await s.read((w) => w.harness.server.blob.head(key))).toBe(true);
  await s.apply(requestExport, 'alice');
  await s.apply(completeExport, 'alice', true);
  expect(await s.read((w) => w.harness.server.blob.head(key))).toBe(false);
  expect(await s.read(downloadedExport, 'alice')).toBeNull();
}, 30000);
