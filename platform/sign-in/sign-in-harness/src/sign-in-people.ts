import { UNSERVED_EMAIL_DOMAIN } from '@platform/sign-in-inhouse-harness/relying-party';
import type {
  AuthSurface,
  ProviderAnswers,
} from '@platform/sign-in-inhouse-harness/types';
import type { OauthProviderId } from '@platform/sign-in-shared/sign-in-method';
import { OAUTH_PROVIDER_IDS } from '@platform/sign-in-shared/sign-in-method';
import fc from 'fast-check';
import { asked, whoIsIn } from './sign-in-moments';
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

export type ProviderStepArgs = {
  readonly clientId: string;
  readonly provider: OauthProviderId;
  readonly answers: ProviderAnswers;
};

const GHOST_EMAIL = 'ghost@nowhere.test';

function arbProvider(): fc.Arbitrary<OauthProviderId> {
  return fc.constantFrom(...OAUTH_PROVIDER_IDS);
}

export function arbEmail(
  s: AuthSurface,
  provider: OauthProviderId
): fc.Arbitrary<string> {
  const shared = s.directory[provider].filter((email) =>
    OAUTH_PROVIDER_IDS.every((other) => s.directory[other].includes(email))
  );
  return fc.oneof(
    {
      weight: 1,
      arbitrary: fc.constantFrom(...s.directory[provider], GHOST_EMAIL),
    },
    ...(shared.length === 0
      ? []
      : [{ weight: 2, arbitrary: fc.constantFrom(...shared) }])
  );
}

function arbAnswers(
  s: AuthSurface,
  provider: OauthProviderId
): fc.Arbitrary<ProviderAnswers> {
  return fc.record({
    email: arbEmail(s, provider),
    consent: fc.constantFrom<'allow' | 'deny'>(
      'allow',
      'allow',
      'allow',
      'deny'
    ),
    emailChoice: fc.constantFrom<'share' | 'hide'>('share', 'hide'),
  });
}

function arbProviderStep(
  s: AuthSurface,
  ids: readonly string[]
): fc.Arbitrary<ProviderStepArgs> {
  return fc
    .record({
      clientId: fc.constantFrom(...ids),
      provider: arbProvider(),
    })
    .chain(({ clientId, provider }) =>
      arbAnswers(s, provider).map((answers) => ({
        clientId,
        provider,
        answers,
      }))
    );
}

export function arbConfirmStep(s: SignInWorld): fc.Arbitrary<ProviderStepArgs> {
  const waiting = asked(s);
  const suggested = waiting.flatMap(
    ({ id: clientId, pendingLink: pending }) => {
      if (pending === null) return [];
      return pending.providers.flatMap((provider) =>
        pending.emails.map((email) => ({ clientId, provider, email }))
      );
    }
  );
  const guided =
    suggested.length === 0
      ? []
      : [
          {
            weight: 3,
            arbitrary: fc
              .constantFrom(...suggested)
              .map(({ clientId, provider, email }) => ({
                clientId,
                provider,
                answers: {
                  email,
                  consent: 'allow' as const,
                  emailChoice: 'share' as const,
                },
              })),
          },
        ];
  return fc.oneof(
    {
      weight: 1,
      arbitrary: arbProviderStep(
        s,
        waiting.map((actor) => actor.id)
      ),
    },
    ...guided
  );
}
