import { expect, test } from 'bun:test';
import {
  appleConsentRevoked,
  confirmPendingLink,
  declinePendingLink,
  signIn,
} from '@pkgs/auth-root-harness-ts/actions';
import {
  accountsOnRecord,
  auth,
  invariantViolations,
  lastOutcome,
  signedInUser,
} from '@pkgs/auth-root-harness-ts/system';
import { AUTH_ERROR } from '@pkgs/auth-root-shared-ts/auth-error-code';

const BOOT_TIMEOUT_MS = 30_000;
const PHONE = 'c0';
const LAPTOP = 'c1';
const UMA = 'uma@unverified.test';
const SHARES = { email: UMA, consent: 'allow', emailChoice: 'share' } as const;
const HIDES = { ...SHARES, emailChoice: 'hide' } as const;

test(
  'proving an account too late still shows the address its provider gives from then on',
  async () => {
    await using s = await auth.run({
      seed: 'matching-account:too-late',
      args: { fabric: 'emulates-sqlite', clientCount: 2 },
    });
    await s.apply(signIn, {
      clientId: LAPTOP,
      provider: 'apple',
      answers: SHARES,
    });
    await s.apply(appleConsentRevoked, UMA);
    for (const clientId of [PHONE, LAPTOP])
      await s.apply(signIn, { clientId, provider: 'google', answers: SHARES });
    await s.apply(declinePendingLink, LAPTOP);
    await s.apply(confirmPendingLink, {
      clientId: PHONE,
      provider: 'apple',
      answers: HIDES,
    });
    expect(await s.read(lastOutcome, PHONE)).toEqual({
      kind: 'error',
      code: AUTH_ERROR.identityAlreadyLinked,
    });
    expect(await s.read(signedInUser, PHONE)).toBeNull();
    const accounts = await s.read(accountsOnRecord);
    expect(accounts).toHaveLength(2);
    expect(accounts.flatMap(({ methods }) => methods)).toContainEqual({
      provider: 'apple',
      email: expect.stringContaining('@privaterelay.appleid.com'),
    });
    expect(await s.read(invariantViolations)).toEqual([]);
  },
  BOOT_TIMEOUT_MS
);
