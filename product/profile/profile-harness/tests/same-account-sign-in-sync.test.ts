import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import sql from '@platform/sql-shared/sql';
import {
  signInWithApple,
  signInWithGoogle,
  signOut,
} from '@product/test-world-harness/auth-actions';
import {
  deviceMemberIdOf,
  localSignInMethodsOf,
  signedInAccountOf,
} from '@product/test-world-harness/identity';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import {
  focusActor,
  openAccount,
} from '@product/test-world-harness/shell-actions';
import {
  removeSignInMethod,
  signInMethodsShown,
} from '@product/test-world-harness/sign-in-method-actions';
import { openHarness } from './open-profile-harness';

// regression: same-account-sign-in-keeps-guest-snapshots
test('upgrading a guest in place refreshes its sign-in method snapshot', async () => {
  await using s = await openHarness();
  await s.apply(focusActor, 'alice');
  const guest = await s.read(deviceMemberIdOf, 'alice');
  if (guest === null) throw new Error('The guest has no local account');
  await s.apply(signInWithApple, 'alice', { account: 'icloud' });
  expect(await s.read(signedInAccountOf, 'alice')).toBe(guest);
  await s.until((harness) => localSignInMethodsOf(harness, 'alice', guest), {
    pred: (methods) => methods.join(',') === 'apple',
    maxMs: 20_000,
  });
});

async function expectAliceMethods(
  s: OpenHarness,
  account: string,
  expected: readonly string[]
): Promise<void> {
  expect(await s.read(signedInAccountOf, 'alice')).toBe(account);
  expect(await s.read(deviceMemberIdOf, 'alice')).toBe(account);
  const linked = await s.read(({ harness }) =>
    harness.serverSql.sqlClient.query(sql<{ provider: string }>`
      SELECT provider FROM auth_external_accounts
      WHERE user_id = ${account} AND deleted_at IS NULL
        AND provider IN ('apple', 'google')
      ORDER BY provider, id
    `)
  );
  expect(linked.map((row) => row.provider)).toEqual([...expected]);
  await s.until((h) => localSignInMethodsOf(h, 'alice', account), {
    pred: (methods) => methods.join(',') === expected.join(','),
    maxMs: 20_000,
  });
  expect(await s.read(signInMethodsShown, 'alice')).toEqual([...expected]);
}

test('returning via Apple updates the saved Google account and removing Apple updates it again', async () => {
  await using s = await openHarness({ mode: 'fast', seed: 1 });
  await s.apply(signInWithGoogle, 'alice');
  const account = present(
    await s.read(signedInAccountOf, 'alice'),
    'Google account'
  );
  await expectAliceMethods(s, account, ['google']);
  await s.apply(openAccount, 'alice');
  await s.apply(signOut, 'alice');
  expect(await s.read(signedInAccountOf, 'alice')).toBeNull();
  expect(await s.read(deviceMemberIdOf, 'alice')).not.toBe(account);
  await s.apply(signInWithApple, 'alice', { account: 'gmail' });
  await expectAliceMethods(s, account, ['apple', 'google']);
  await s.apply(removeSignInMethod, 'alice', 'apple');
  await expectAliceMethods(s, account, ['google']);
}, 120_000);
