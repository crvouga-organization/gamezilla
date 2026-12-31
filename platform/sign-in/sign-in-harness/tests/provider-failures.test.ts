import { describe, expect, test } from 'bun:test';
import type { SystemScript } from '@platform/deterministic-scenario-shared/system-script';
import { signIn } from '@platform/sign-in-harness/authentication-attempts';
import {
  clearProviderFaults,
  rotateProviderKeys,
  setProviderFault,
} from '@platform/sign-in-harness/provider-events';
import { signOut } from '@platform/sign-in-harness/sign-in-actions';
import type { ProviderStepArgs } from '@platform/sign-in-harness/sign-in-people';
import type { SignInWorld } from '@platform/sign-in-harness/sign-in-world';
import { SIGN_IN_TARGET, signInSetup } from '@platform/sign-in-harness/system';
import { AUTH_FAULTS } from '@platform/sign-in-inhouse-harness/oauth-faults';
import {
  accountsOnRecord,
  lastOutcome,
  signedInUser,
} from '@platform/sign-in-inhouse-harness/reads';
import { AUTH_ERROR } from '@platform/sign-in-shared/auth-error-code';
import type { OauthProviderId } from '@platform/sign-in-shared/sign-in-method';

const BOOT_TIMEOUT_MS = 30_000;
const DEVICE = 'c0';

const EMAIL: Readonly<Record<OauthProviderId, string>> = {
  google: 'alice@gmail.com',
  apple: 'alice@icloud.com',
};

function signInWith(provider: OauthProviderId): ProviderStepArgs {
  return {
    clientId: DEVICE,
    provider,
    answers: { email: EMAIL[provider], consent: 'allow', emailChoice: 'share' },
  };
}

async function open(seed: string): Promise<SystemScript<SignInWorld>> {
  return await SIGN_IN_TARGET.open(signInSetup(seed, 1));
}

const FAILURES: readonly (readonly [string, OauthProviderId])[] = [
  ['google.token-500', 'google'],
  ['google.invalid-client', 'google'],
  ['google.userinfo-500', 'google'],
  ['google.userinfo-401', 'google'],
  ['apple.token-500', 'apple'],
  ['apple.unknown-key', 'apple'],
  ['apple.token-stale-2h', 'apple'],
  ['apple.clock-ahead-10m', 'apple'],
];

const SOUND_QUIRKS: readonly string[] = [
  'apple.string-booleans',
  'apple.clock-ahead-2m',
];

describe('a provider failing to vouch', () => {
  test('every failure mode is a known provider fault', () => {
    for (const [fault] of [...FAILURES, ...SOUND_QUIRKS.map((f) => [f])]) {
      expect(AUTH_FAULTS[fault]).toBeDefined();
    }
  });

  for (const [fault, provider] of FAILURES) {
    test(
      `${fault}: signing in fails plainly, changes nothing, and works once it clears`,
      async () => {
        await using s = await open(`provider-failure:${fault}`);
        await s.apply(setProviderFault, fault);
        await s.apply(signIn, signInWith(provider));
        expect(await s.read(lastOutcome, DEVICE)).toEqual({
          kind: 'error',
          code: AUTH_ERROR.providerFailed,
        });
        expect(await s.read(signedInUser, DEVICE)).toBeNull();
        expect(await s.read(accountsOnRecord)).toEqual([]);

        await s.apply(clearProviderFaults, provider);
        await s.apply(signIn, signInWith(provider));
        expect(await s.read(lastOutcome, DEVICE)).toEqual({ kind: 'ok' });
        expect(await s.read(signedInUser, DEVICE)).not.toBeNull();
      },
      BOOT_TIMEOUT_MS
    );
  }
});

describe('a provider vouching in an unusual but sound way', () => {
  for (const fault of SOUND_QUIRKS) {
    test(
      `${fault}: signing in still works`,
      async () => {
        await using s = await open(`provider-quirk:${fault}`);
        await s.apply(setProviderFault, fault);
        await s.apply(signIn, signInWith('apple'));
        expect(await s.read(lastOutcome, DEVICE)).toEqual({ kind: 'ok' });
        expect(await s.read(signedInUser, DEVICE)).not.toBeNull();
      },
      BOOT_TIMEOUT_MS
    );
  }

  test(
    'Apple rotating its signing keys still signs the same account in',
    async () => {
      await using s = await open('provider-quirk:apple-key-rotation');
      await s.apply(signIn, signInWith('apple'));
      const account = await s.read(signedInUser, DEVICE);
      expect(account).not.toBeNull();
      await s.apply(signOut, DEVICE);
      await s.apply(rotateProviderKeys, 'apple');
      await s.apply(signIn, signInWith('apple'));
      expect(await s.read(signedInUser, DEVICE)).toBe(account);
    },
    BOOT_TIMEOUT_MS
  );
});
