import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import sql from '@platform/sql-shared/sql';
import {
  cancelDeletion,
  proveAccount,
  reviewDeletion,
} from '@product/account-privacy-harness/privacy-actions';
import {
  privacyStatus,
  privacyText,
} from '@product/account-privacy-harness/privacy-reads';
import { proofAges } from '@product/account-privacy-harness/retention-jobs';
import {
  openProfileAddress,
  profileAddress,
} from '@product/profile-harness/profile-direct-open';
import {
  partition,
  restartApp,
  restoreActorConnection,
} from '@product/test-world-harness/actions';
import { actorUi } from '@product/test-world-harness/actor-ui';
import {
  actorLocalSql,
  deviceMemberIdOf,
  signedInAccountOf,
} from '@product/test-world-harness/identity';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { signedOutNoticeShown } from '@product/test-world-harness/shell-notices';
import { openHarness } from './open-profile-harness';

const mutations = '/api/mutations';
const deletion = '/profile/privacy?task=delete';

async function review(s: OpenHarness) {
  await s.apply(proveAccount, 'alice');
  const owner = present(
    await s.read(signedInAccountOf, 'alice'),
    'signed-in owner'
  );
  await s.apply(reviewDeletion, 'alice');
  const ui = await s.read(actorUi, 'alice');
  const confirm = ui.get('privacy-delete-confirm');
  await confirm.expect.visible();
  const net = await s.read((w) => w.harness.net);
  return { owner, confirm, net };
}

async function queued(s: OpenHarness) {
  const db = present(await s.read(actorLocalSql, 'alice'), 'device database');
  return db.query(sql<{ id: string }>`
    SELECT id FROM sync_engine_mutations
    WHERE name = 'confirmAccountDeletion' AND deleted_at IS NULL
    ORDER BY seq
  `);
}

async function expectPending(s: OpenHarness) {
  const pending = await s.read(privacyText, 'alice', 'privacy-delete-pending');
  expect(pending).not.toBeNull();
  expect(pending).toContain('not confirmed yet');
  expect(pending).toContain('retry automatically');
  expect(
    await s.read(privacyText, 'alice', 'privacy-delete-access')
  ).toBeNull();
  expect(await s.read(privacyText, 'alice', 'privacy-delete-modal')).toBeNull();
  expect(await s.read(privacyText, 'alice', 'privacy-export-first')).toBeNull();
  expect(
    await s.read(privacyText, 'alice', 'privacy-deletion-receipt')
  ).toBeNull();
}

async function expectReceipt(s: OpenHarness, owner: string) {
  await s.until((w) => privacyText(w, 'alice', 'privacy-deletion-outcome'), {
    maxMs: 150_000,
    pred: (text) => text !== null,
  });
  await s.advanceTime(2_000);
  expect(
    await s.read(privacyText, 'alice', 'privacy-deletion-outcome')
  ).toContain('complete by');
  expect(await s.read(profileAddress, 'alice')).toBe(
    '/profile/privacy?task=receipt'
  );
  expect(await s.read(deviceMemberIdOf, 'alice')).not.toBe(owner);
  expect(await s.read(signedInAccountOf, 'alice')).toBeNull();
  expect(
    await s.read(
      async (w) => (await w.actors.get('alice')?.sessionToken()) === null
    )
  ).toBe(true);
  expect(await s.read(signedOutNoticeShown, 'alice')).toBeNull();
  for (const control of [
    'privacy-delete-review',
    'privacy-delete-confirm',
    'privacy-export-request',
    'privacy-delete-access',
  ]) {
    expect(await s.read(privacyText, 'alice', control)).toBeNull();
  }
}

test.each(['accepted', 'refused'] as const)(
  'a deletion interrupted after confirmation stays pending across restart until %s',
  async (outcome) => {
    await using s = await openHarness({ mode: 'fast', seed: 1 });
    const { owner, confirm, net } = await review(s);
    const held = net.holdHttp('alice', mutations);
    try {
      await confirm.tap();
      await s.until(() => held.requestsStarted() > 0, { maxMs: 5_000 });
      await s.apply(partition, 'alice');
      await s.advanceTime(18_000);
      expect(
        await s.read(privacyText, 'alice', 'privacy-delete-modal')
      ).toContain('Not confirmed yet');
      await s.apply(cancelDeletion, 'alice');
      await s.advanceTime(500);
      const queue = await queued(s);
      expect(queue).toHaveLength(1);
      await expectPending(s);
      await s.apply(openProfileAddress, 'alice', '/profile/privacy');
      await s.apply(openProfileAddress, 'alice', deletion);
      await expectPending(s);
      await s.apply(restartApp, 'alice');
      await s.apply(openProfileAddress, 'alice', deletion);
      await expectPending(s);
      expect(await queued(s)).toEqual(queue);
      expect((await s.read(privacyStatus, owner)).deletion).toBe('Active');
      if (outcome === 'refused') await s.apply(proofAges, 600_001);
      await s.apply(restoreActorConnection, 'alice');
      await s.advanceTime(1_000);
      await expectPending(s);
      expect(await queued(s)).toEqual(queue);
    } finally {
      net.releaseHttp('alice', mutations);
    }
    if (outcome === 'accepted') {
      await expectReceipt(s, owner);
      expect((await s.read(privacyStatus, owner)).deletion).toBe('Deleting');
    } else {
      await s.until((w) => privacyText(w, 'alice', 'privacy-delete-failed'), {
        pred: (text) => text !== null,
        maxMs: 20_000,
      });
      expect(
        await s.read(privacyText, 'alice', 'privacy-delete-failed')
      ).toContain('Nothing was deleted');
      expect(
        await s.read(privacyText, 'alice', 'privacy-delete-access')
      ).toContain('Prove the account again');
      expect(
        await s.read(privacyText, 'alice', 'privacy-delete-pending')
      ).toBeNull();
      expect(
        await s.read(privacyText, 'alice', 'privacy-delete-review')
      ).toBeNull();
      expect(await queued(s)).toHaveLength(0);
      expect(await s.read(signedInAccountOf, 'alice')).toBe(owner);
      expect((await s.read(privacyStatus, owner)).deletion).toBe('Active');
    }
  },
  120_000
);

test.each(['open', 'restarted'] as const)(
  'a lost deletion reply leads to the read-only receipt while the reply is held with the app %s',
  async (app) => {
    await using s = await openHarness({ mode: 'fast', seed: 1 });
    const { owner, confirm, net } = await review(s);
    const held = net.holdHttp('alice', mutations);
    let accepted = false;
    held.acceptWithoutAnswer(() => {
      accepted = true;
    });
    try {
      await confirm.tap();
      await s.until(() => accepted, { maxMs: 5_000 });
      expect((await s.read(privacyStatus, owner)).deletion).toBe('Deleting');
      if (app === 'restarted') {
        await s.apply(partition, 'alice');
        await s.apply(restartApp, 'alice');
        await s.apply(openProfileAddress, 'alice', deletion);
        await expectPending(s);
        await s.apply(restoreActorConnection, 'alice');
      }
      await expectReceipt(s, owner);
    } finally {
      net.releaseHttp('alice', mutations);
    }
  },
  120_000
);

test('reviewing and cancelling deletion sends no mutation or idle receipt check', async () => {
  await using s = await openHarness({ mode: 'fast', seed: 1 });
  const { owner, net } = await review(s);
  await s.advanceTime(2_000);
  const post = net.holdHttp('alice', mutations);
  const read = net.holdHttp('alice', '/api/query');
  try {
    await s.advanceTime(150_000);
    await s.apply(cancelDeletion, 'alice');
    await s.advanceTime(150_000);
    expect(post.requestsStarted()).toBe(0);
    expect(read.requestsStarted()).toBe(0);
    expect(await queued(s)).toHaveLength(0);
    expect((await s.read(privacyStatus, owner)).deletion).toBe('Active');
  } finally {
    net.releaseHttp('alice', mutations);
    net.releaseHttp('alice', '/api/query');
  }
}, 120_000);
