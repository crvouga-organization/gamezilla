import { expect, test } from 'bun:test';
import {
  confirmPendingLink,
  declinePendingLink,
  signIn,
} from '@platform/sign-in-harness/authentication-attempts';
import { appleConsentRevoked } from '@platform/sign-in-harness/provider-events';
import { SIGN_IN_TARGET, signInSetup } from '@platform/sign-in-harness/system';
import {
  accountsOnRecord,
  lastOutcome,
  signedInUser,
} from '@platform/sign-in-inhouse-harness/reads';
import { AUTH_ERROR } from '@platform/sign-in-shared/auth-error-code';

const BOOT_TIMEOUT_MS = 30_000;
const PHONE = 'c0';
const LAPTOP = 'c1';
const UMA = 'uma@unverified.test';
const SHARES = { email: UMA, consent: 'allow', emailChoice: 'share' } as const;
const HIDES = { ...SHARES, emailChoice: 'hide' } as const;

test(
  'proving an account too late still shows the address its provider gives from then on',
  async () => {
    await using s = await SIGN_IN_TARGET.open(
      signInSetup('matching-account:too-late', 2)
    );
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
  },
  BOOT_TIMEOUT_MS
);
