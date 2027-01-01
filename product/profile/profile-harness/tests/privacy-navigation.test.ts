import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import {
  askForExport,
  confirmDeletion,
  openPrivacy,
  proveAccount,
} from '@product/account-privacy-harness/privacy-actions';
import { privacyText } from '@product/account-privacy-harness/privacy-reads';
import {
  proofAges,
  runPrivacyJobs,
} from '@product/account-privacy-harness/retention-jobs';
import {
  openProfileAddress,
  pressProfileControl,
  profileAddress,
} from '@product/profile-harness/profile-direct-open';
import { Handles } from '@product/test-ids-shared/handles';
import { openHarness } from './open-profile-harness';

async function seedDeviceReceipt(s: Awaited<ReturnType<typeof openHarness>>) {
  const db = await s.read((h) => h.actors.get('alice')?.localSql());
  if (!db) throw new Error('Missing in-memory device database');
  const stamp = '2026-11-02T12:00:00.000Z';
  await db.run(sql`INSERT INTO profile_deletion_receipts
    (id, owner_id, confirmed_at, erase_by, cancellation_status, created_at, updated_at)
    VALUES ('prior', 'prior', ${stamp}, '2026-12-02T12:00:00.000Z', 'pending', ${stamp}, ${stamp})`);
}

test.each(['waiting', 'returning'] as const)(
  'an export is ready for a %s owner without reloading the app',
  async (activity) => {
    await using s = await openHarness({ mode: 'fast' });
    await s.apply(proveAccount, 'alice');
    await s.apply(askForExport, 'alice');
    expect(
      await s.read(privacyText, 'alice', 'privacy-export-preparing')
    ).not.toBeNull();
    if (activity === 'returning')
      await s.apply(pressProfileControl, 'alice', Handles.navBack);
    await s.apply(proofAges, 1_001);
    await s.apply(runPrivacyJobs);
    if (activity === 'returning') {
      expect(await s.read(profileAddress, 'alice')).toBe('/more/account');
      await s.apply(pressProfileControl, 'alice', 'account-privacy');
    }
    await s.until(
      (world) => privacyText(world, 'alice', 'privacy-export-ready'),
      { maxMs: 10_000, pred: (text) => text !== null }
    );
    expect(await s.read(profileAddress, 'alice')).toBe(
      '/profile/privacy?task=export&from=account'
    );
  },
  120_000
);

test('confirming deletion opens the receipt across the automatic sign-out', async () => {
  await using s = await openHarness({ mode: 'fast' });
  await s.apply(proveAccount, 'alice');
  await s.apply(confirmDeletion, 'alice');
  expect(await s.read(profileAddress, 'alice')).toBe(
    '/profile/privacy?task=receipt'
  );
  expect(
    await s.read(privacyText, 'alice', 'privacy-deletion-outcome')
  ).toContain('complete by');
  expect(
    await s.read(privacyText, 'alice', 'privacy-delete-review')
  ).toBeNull();
  expect(
    await s.read(privacyText, 'alice', 'privacy-export-request')
  ).toBeNull();
}, 240_000);

test('a signed-out device can read its receipt without being asked to sign in again', async () => {
  await using s = await openHarness({ mode: 'fast' });
  await s.apply(openProfileAddress, 'alice', '/profile');
  await seedDeviceReceipt(s);
  await s.apply(openPrivacy, 'alice', 'receipt');
  expect(
    await s.read(privacyText, 'alice', 'privacy-deletion-outcome')
  ).toContain('confirmed');
  expect(
    await s.read(privacyText, 'alice', 'privacy-delete-access')
  ).toBeNull();
  expect(
    await s.read(privacyText, 'alice', 'privacy-export-access')
  ).toBeNull();
}, 240_000);

test('a previous device receipt stays separate from both current Account destinations', async () => {
  await using s = await openHarness({ mode: 'fast' });
  await s.apply(proveAccount, 'alice');
  await seedDeviceReceipt(s);
  await s.apply(openProfileAddress, 'alice', '/more/account');
  for (const [link, task, choice] of [
    ['account-privacy', 'export', 'privacy-export-request'],
    ['account-delete', 'delete', 'privacy-delete-review'],
  ] as const) {
    await s.apply(pressProfileControl, 'alice', link);
    expect(await s.read(profileAddress, 'alice')).toBe(
      `/profile/privacy?task=${task}&from=account`
    );
    expect(await s.read(privacyText, 'alice', choice)).not.toBeNull();
    expect(
      await s.read(privacyText, 'alice', 'privacy-deletion-outcome')
    ).toBeNull();
    await s.apply(pressProfileControl, 'alice', Handles.navBack);
    expect(await s.read(profileAddress, 'alice')).toBe('/more/account');
  }
  await s.apply(openPrivacy, 'alice', 'receipt');
  expect(
    await s.read(privacyText, 'alice', 'privacy-cancellation-outcome')
  ).toContain('still being completed');
  expect(
    await s.read(privacyText, 'alice', 'privacy-deletion-task')
  ).toBeNull();
  expect(await s.read(privacyText, 'alice', 'privacy-export-task')).toBeNull();
  await s.apply(pressProfileControl, 'alice', Handles.navBack);
  expect(await s.read(profileAddress, 'alice')).toBe('/profile/privacy');
  await s.apply(pressProfileControl, 'alice', 'privacy-open-delete');
  await s.apply(pressProfileControl, 'alice', 'privacy-export-first');
  expect(await s.read(profileAddress, 'alice')).toBe(
    '/profile/privacy?task=export'
  );
  expect(
    await s.read(privacyText, 'alice', 'privacy-delete-review')
  ).toBeNull();
  await s.apply(pressProfileControl, 'alice', Handles.navBack);
  expect(await s.read(profileAddress, 'alice')).toBe(
    '/profile/privacy?task=delete'
  );
  expect(await s.read(privacyText, 'alice', 'privacy-delete-modal')).toBeNull();
}, 240_000);

test('a conflicting export link cannot select deletion or another account’s data', async () => {
  await using s = await openHarness({ mode: 'fast' });
  await s.apply(proveAccount, 'bob');
  await s.apply(
    openProfileAddress,
    'bob',
    '/profile/privacy/export/another-account?task=delete&from=account'
  );
  expect(
    await s.read(privacyText, 'bob', 'privacy-export-owner-denial')
  ).toContain('another account');
  expect(await s.read(privacyText, 'bob', 'privacy-deletion-task')).toBeNull();
  expect(await s.read(privacyText, 'bob', 'privacy-export-request')).toBeNull();
  expect(await s.read(privacyText, 'bob', 'privacy-export-ready')).toBeNull();
}, 240_000);

test('both Account destinations require renewed proof before offering a sensitive action', async () => {
  await using s = await openHarness({ mode: 'fast' });
  await s.apply(proveAccount, 'alice');
  await s.apply(proofAges, 600_001);
  await s.apply(openProfileAddress, 'alice', '/more/account');
  for (const [link, access, control] of [
    ['account-privacy', 'privacy-export-access', 'privacy-export-request'],
    ['account-delete', 'privacy-delete-access', 'privacy-delete-review'],
  ] as const) {
    await s.apply(pressProfileControl, 'alice', link);
    expect(await s.read(privacyText, 'alice', access)).toContain(
      'Prove the account again'
    );
    expect(await s.read(privacyText, 'alice', control)).toBeNull();
    await s.apply(pressProfileControl, 'alice', Handles.navBack);
    expect(await s.read(profileAddress, 'alice')).toBe('/more/account');
  }
}, 240_000);
