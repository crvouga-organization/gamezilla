import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import {
  askForExport,
  confirmDeletion,
  proveAccount,
} from '@product/account-privacy-harness/privacy-actions';
import {
  privacyNotice,
  privacyStatus,
} from '@product/account-privacy-harness/privacy-reads';
import {
  privacyTimePasses,
  runPrivacyJobs,
} from '@product/account-privacy-harness/retention-jobs';
import { signedInAccountOf } from '@product/test-world-harness/identity';
import { openHarness } from './open-profile-harness';

// regression: outbox-postponed-event-delivered-at-once
test('a confirmed deletion is not erased by the next outbox drain', async () => {
  await using s = await openHarness();
  await s.apply(proveAccount, 'alice');
  const accountId = String(await s.read(signedInAccountOf, 'alice'));
  await s.apply(confirmDeletion, 'alice');
  await s.apply(runPrivacyJobs);
  expect(await s.read(privacyStatus, accountId)).toMatchObject({
    deletion: 'Deleting',
  });
}, 240_000);

test('account erasure scrubs reports by and about the account only', async () => {
  await using s = await openHarness();
  await s.apply(proveAccount, 'alice');
  const account = await s.read(signedInAccountOf, 'alice');
  if (!account) throw new Error('Missing account');
  const db = await s.read((h) => h.harness.serverSql.sqlClient);
  for (const [id, reporter, subject] of [
    ['sent', account, 'bob'],
    ['received', 'bob', account],
    ['unrelated', 'bob', 'carol'],
  ] as const) {
    await db.run(sql`INSERT INTO friends_reports
      (id, reporter_id, subject_id, reason, target_kind, target_id, evidence, detail, review_key, created_at)
      VALUES (${id}, ${reporter}, ${subject}, 'spam', 'profile', ${subject}, 'sample', 'detail', ${id}, '2026-01-01T00:00:00.000Z')`);
  }
  await s.apply(confirmDeletion, 'alice');
  await s.apply(privacyTimePasses, 30 * 86_400_000);
  expect((await s.read(privacyStatus, account)).deletion).toBe('Deleted');
  expect(
    await db.query(sql<{ id: string }>`SELECT id FROM friends_reports
    WHERE deleted_at IS NOT NULL AND reporter_id IS NULL AND subject_id IS NULL
    AND target_id IS NULL AND target_kind IS NULL AND reason IS NULL
    AND evidence IS NULL AND detail IS NULL AND review_key IS NULL ORDER BY id`)
  ).toEqual([{ id: 'received' }, { id: 'sent' }]);
  expect(
    await db.query(sql<{ id: string }>`SELECT id FROM friends_reports
    WHERE deleted_at IS NULL AND evidence = 'sample'`)
  ).toEqual([{ id: 'unrelated' }]);
}, 240_000);

// regression: outbox-postponed-event-delivered-at-once
test('a requested export is shown as being prepared before it is prepared', async () => {
  await using s = await openHarness();
  await s.apply(proveAccount, 'alice');
  await s.apply(askForExport, 'alice');
  expect(
    await s.read(privacyNotice, 'alice', 'privacy-export-preparing')
  ).toContain('within 24 hours');
}, 240_000);
