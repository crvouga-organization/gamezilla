import { identityKey } from '@platform/sign-in-inhouse-harness/model';
import { AUTH_FAULTS } from '@platform/sign-in-inhouse-harness/oauth-faults';
import { grantOf } from '@platform/sign-in-inhouse-harness/provider-grants';
import {
  accountAt,
  NO_PROVIDER_FAULTS,
} from '@platform/sign-in-inhouse-harness/providers';
import type { AuthSurface } from '@platform/sign-in-inhouse-harness/types';
import {
  appleAccountDeletedFlow,
  appleConsentRevokedFlow,
  appleRelayForwardingFlow,
  googleEmailChangedFlow,
  rotateKeysFlow,
  setFaultsFlow,
} from '@platform/sign-in-inhouse-harness/world-flows';
import {
  OAUTH_PROVIDER_IDS,
  type OauthProviderId,
} from '@platform/sign-in-shared/sign-in-method';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import type { Action } from '@platform/test-runtime-shared/effect';
import { gen } from '@platform/test-runtime-shared/fast-check';
import fc from 'fast-check';
import { appleIsUsed, somebodyCame } from './sign-in-moments';
import { arbEmail, knownPeople, somebody } from './sign-in-people';
import { type Act, NO_ACT } from './sign-in-record';
import { type SignInWorld, undertake } from './sign-in-world';

const CHANGING_A_SETTING_MS = 2_000;

export function sample<T>(arbitrary: (world: SignInWorld) => fc.Arbitrary<T>) {
  return (world: SignInWorld) => gen(arbitrary(world));
}

export async function outside(
  world: SignInWorld,
  act: Act,
  perform: () => Promise<void> | void,
  unpredictable = world.notices.holds()
): Promise<void> {
  await undertake(world, {
    device: null,
    unpredictable,
    describe: () => act,
    perform: async () => {
      await perform();
      world.proofs.clear();
      return world.trouble.round?.disturbed !== true;
    },
  });
}

function rowOf({ trouble }: SignInWorld, key: string): string | undefined {
  return trouble.last?.methods.get(key)?.row;
}

async function forwardsMail(
  world: SignInWorld,
  email: string,
  forwarding: boolean
): Promise<void> {
  const apple = world.store.idps.apple;
  const known = accountAt(apple, email);
  if (known === null) return;
  await world.session.advanceTime(CHANGING_A_SETTING_MS);
  const { subject, granted, emailChoice } = await grantOf(
    apple,
    'apple',
    known.id
  );
  const hidden = granted && emailChoice === 'hide';
  const row = rowOf(world, identityKey('apple', subject)) ?? '';
  if (hidden) world.facts.forwarding.set(row, forwarding);
  else world.facts.forwarding.delete(row);
  world.notices.concerning(NO_ACT);
  const appleIsSilent = !hidden || world.notices.holds();
  await outside(
    world,
    NO_ACT,
    () => appleRelayForwardingFlow(world, { email, forwarding }),
    appleIsSilent
  );
}

async function atApple(
  world: SignInWorld,
  email: string,
  end: {
    readonly kind: 'consent-ended' | 'apple-account-deleted';
    readonly tell: (surface: AuthSurface, email: string) => Promise<void>;
  }
): Promise<void> {
  const apple = world.store.idps.apple;
  const known = accountAt(apple, email);
  if (known === null) return;
  const { subject, granted } = await grantOf(apple, 'apple', known.id);
  const proves = identityKey('apple', subject);
  const about: Act = {
    ...NO_ACT,
    kind: granted ? end.kind : 'other',
    proves,
  };
  world.facts.forwarding.delete(rowOf(world, proves) ?? '');
  world.notices.concerning(about);
  const held = world.notices.holds();
  await undertake(world, {
    device: null,
    unpredictable: held,
    describe: () => (held ? NO_ACT : about),
    perform: async () => {
      await end.tell(world, email);
      world.proofs.clear();
      return world.trouble.round?.disturbed !== true;
    },
  });
}

const appleEmail = (world: SignInWorld) => {
  const users = knownPeople(world).filter(
    ({ provider }) => provider === 'apple'
  );
  return users.length === 0
    ? somebody(world, 'apple')
    : fc.oneof(
        {
          weight: 4,
          arbitrary: fc.constantFrom(...users.map(({ email }) => email)),
        },
        { weight: 1, arbitrary: somebody(world, 'apple') }
      );
};

export const whileHeld =
  (held: number, otherwise: number) =>
  ({ notices }: SignInWorld): number =>
    notices.holds() ? held : otherwise;

function outsideAction<A>(
  name: string,
  how: {
    readonly weight: number;
    readonly sample: (world: SignInWorld) => fc.Arbitrary<A>;
    readonly perform: (world: SignInWorld, args: A) => void;
    readonly enabled?: (world: SignInWorld) => boolean;
  }
): Action<SignInWorld, [A]> {
  return defineAction<SignInWorld, [A]>({
    name,
    weight: how.weight,
    ...(how.enabled === undefined ? {} : { enabled: how.enabled }),
    sample: sample(how.sample),
    act: (world, args) =>
      outside(world, NO_ACT, () => {
        world.notices.concerning(NO_ACT);
        how.perform(world, args);
      }),
  });
}

const provider = () => fc.constantFrom(...OAUTH_PROVIDER_IDS);
export const googleEmailChanged = outsideAction('googleEmailChanged', {
  weight: 0.3,
  enabled: somebodyCame,
  sample: (s) => arbEmail(s, 'google'),
  perform: googleEmailChangedFlow,
});
export const rotateProviderKeys = outsideAction('rotateProviderKeys', {
  weight: 0.5,
  enabled: somebodyCame,
  sample: provider,
  perform: rotateKeysFlow,
});
export const clearProviderFaults = outsideAction<OauthProviderId>(
  'clearProviderFaults',
  {
    weight: 2,
    enabled: ({ store }) =>
      OAUTH_PROVIDER_IDS.some(
        (id) => store.idps[id].faults() !== NO_PROVIDER_FAULTS
      ),
    sample: provider,
    perform: (world, id) => setFaultsFlow(world, id, null),
  }
);
export const setProviderFault = outsideAction<string>('setProviderFault', {
  weight: 1,
  sample: () => fc.constantFrom(...Object.keys(AUTH_FAULTS)),
  perform: (world, name) => {
    const fault = AUTH_FAULTS[name];
    if (fault === undefined) throw new Error(`Unknown provider fault ${name}`);
    setFaultsFlow(world, fault.provider, fault.patch);
  },
});

export const appleConsentRevoked = defineAction<SignInWorld, [string]>({
  name: 'appleConsentRevoked',
  weight: whileHeld(12, 3),
  enabled: appleIsUsed,
  sample: sample(appleEmail),
  act: (world, email) =>
    atApple(world, email, {
      kind: 'consent-ended',
      tell: appleConsentRevokedFlow,
    }),
});

export const appleAccountDeleted = defineAction<SignInWorld, [string]>({
  name: 'appleAccountDeleted',
  weight: whileHeld(2, 0.6),
  enabled: appleIsUsed,
  sample: sample(appleEmail),
  act: (world, email) =>
    atApple(world, email, {
      kind: 'apple-account-deleted',
      tell: appleAccountDeletedFlow,
    }),
});

export const appleRelayForwarding = defineAction<
  SignInWorld,
  [{ readonly email: string; readonly forwarding: boolean }]
>({
  name: 'appleRelayForwarding',
  weight: whileHeld(12, 1.5),
  enabled: appleIsUsed,
  sample: sample((world) =>
    fc.record({ email: somebody(world, 'apple'), forwarding: fc.boolean() })
  ),
  act: (world, { email, forwarding }) => forwardsMail(world, email, forwarding),
});
