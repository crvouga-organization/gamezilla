import type { ProviderStepArgs } from '@pkgs/auth-root-harness-ts/actions';
import { UNSERVED_EMAIL_DOMAIN } from '@pkgs/auth-root-harness-ts/relying-party';
import type { ActorState } from '@pkgs/auth-root-harness-ts/types';
import type { OauthProviderId } from '@pkgs/auth-root-shared-ts/sign-in-method';
import { OAUTH_PROVIDER_IDS } from '@pkgs/auth-root-shared-ts/sign-in-method';
import fc from 'fast-check';
import { whoIsIn } from './sign-in-moments';
import type { SignInWorld } from './sign-in-world';

function deviceIds({ clients }: SignInWorld): readonly string[] {
  return [...clients.keys()];
}

export const anyDevice = (world: SignInWorld) =>
  fc.constantFrom(...deviceIds(world));

export const offline = (world: SignInWorld) => {
  const cut = [...world.clients.values()].filter(({ online }) => !online);
  return cut.length === 0
    ? anyDevice(world)
    : fc.constantFrom(...cut.map(({ id }) => id));
};

export const account = (world: SignInWorld): fc.Arbitrary<string> => {
  const known = whoIsIn(world);
  return known.length === 0
    ? anyDevice(world)
    : fc.oneof(
        { weight: 4, arbitrary: fc.constantFrom(...known) },
        { weight: 1, arbitrary: anyDevice(world) }
      );
};

export function somebody(
  world: SignInWorld,
  provider: OauthProviderId
): fc.Arbitrary<string> {
  const here = world.directory[provider];
  const cast = world.cast.filter((email) => here.includes(email));
  return fc.oneof(
    { weight: cast.length === 0 ? 0 : 7, arbitrary: anyOf(cast) },
    { weight: 1, arbitrary: anyOf(here) }
  );
}

function rarely<Usual extends string, Rare extends string>(
  usual: Usual,
  rare: Rare,
  times = 5
): fc.Arbitrary<Usual | Rare> {
  return fc.oneof(
    { weight: times, arbitrary: fc.constant(usual) },
    { weight: 1, arbitrary: fc.constant(rare) }
  );
}

export function anyOf(emails: readonly string[]): fc.Arbitrary<string> {
  return fc.constantFrom(...emails, ...(emails.length === 0 ? ['nobody'] : []));
}

type Person = {
  readonly provider: OauthProviderId;
  readonly email: string;
};

export function knownPeople({ trouble }: SignInWorld): readonly Person[] {
  const methods = [...(trouble.last?.methods.values() ?? [])];
  return methods.flatMap(({ provider: used, email, hidden }) => {
    const provider = OAUTH_PROVIDER_IDS.find((id) => id === used);
    return provider === undefined || email === null || hidden
      ? []
      : [{ provider, email }];
  });
}

export function atProvider(
  world: SignInWorld,
  devices: fc.Arbitrary<string>
): fc.Arbitrary<ProviderStepArgs> {
  const known = knownPeople(world);
  const anybody = fc
    .constantFrom(...OAUTH_PROVIDER_IDS)
    .chain((provider) =>
      somebody(world, provider).map((email): Person => ({ provider, email }))
    );
  const person =
    known.length === 0
      ? anybody
      : fc.oneof(
          { weight: 3, arbitrary: anybody },
          { weight: 2, arbitrary: fc.constantFrom(...known) }
        );
  return person.chain(({ provider, email }) =>
    fc.record({
      clientId: devices,
      provider: fc.constant(provider),
      answers: fc.record({
        email: fc.constant(email),
        consent: rarely('allow', 'deny'),
        emailChoice: rarely('share', 'hide', provider === 'apple' ? 2 : 5),
      }),
    })
  );
}

export function asked({ clients }: SignInWorld): readonly ActorState[] {
  return [...clients.values()].filter(
    ({ pendingLink }) => pendingLink !== null
  );
}

export const mailbox = ({ cast }: SignInWorld) =>
  fc.oneof(
    { weight: 12, arbitrary: anyOf(cast) },
    {
      weight: 1,
      arbitrary: fc.constantFrom(
        'erin@mail.test',
        `frank@${UNSERVED_EMAIL_DOMAIN}`,
        'nowhere'
      ),
    }
  );
