import { present } from '@platform/assert-shared/present';
import {
  confirmPendingFlow,
  declinePendingFlow,
  signInFlow,
} from '@platform/sign-in-inhouse-harness/client-flows';
import {
  openEmailLinkFlow,
  requestEmailLinkFlow,
} from '@platform/sign-in-inhouse-harness/email-link-flows';
import { identityKey } from '@platform/sign-in-inhouse-harness/model';
import fc from 'fast-check';
import {
  clientOf,
  itself,
  onDevice,
  parkedOn,
  provenBy,
} from './device-actions';
import { asked } from './sign-in-moments';
import {
  anyDevice,
  anyOf,
  arbConfirmStep,
  atProvider,
  mailbox,
  type ProviderStepArgs,
} from './sign-in-people';

type EmailLinkArgs = { readonly clientId: string; readonly email: string };
type MailNumber = { readonly clientId: string; readonly number: number };

export const signIn = onDevice<ProviderStepArgs>('signIn', clientOf, {
  perform: (world, { provider, answers }, actor) =>
    signInFlow(world, actor, provider, answers),
  weight: 9,
  sample: (world) => atProvider(world, anyDevice(world)),
  describe: async (world, args) => ({
    kind: 'prove',
    proves: await provenBy(world, args),
  }),
});

export const confirmPendingLink = onDevice<ProviderStepArgs>(
  'confirmPendingLink',
  clientOf,
  {
    perform: (world, { provider, answers }, actor) =>
      confirmPendingFlow(world, actor, provider, answers),
    enabled: (world) => asked(world).length > 0,
    sample: arbConfirmStep,
    weight: 14,
    describe: async (world, args, actor) => ({
      kind: 'prove',
      proves: await provenBy(world, args),
      ...parkedOn(world, actor.pendingLink?.token ?? null),
    }),
  }
);

export const declinePendingLink = onDevice<string>(
  'declinePendingLink',
  itself,
  {
    perform: (world, _id, actor) => declinePendingFlow(world, actor),
    enabled: (world) => asked(world).length > 0,
    sample: (world) =>
      fc.constantFrom(...asked(world).map((actor) => actor.id)),
    weight: 7,
    describe: (world, _id, actor) => ({
      kind: 'separate',
      ...parkedOn(world, actor.pendingLink?.token ?? null),
    }),
  }
);

export const requestEmailLink = onDevice<EmailLinkArgs>(
  'requestEmailLink',
  clientOf,
  {
    perform: (world, { email }, actor) =>
      requestEmailLinkFlow(world, actor, { email, prove: false }),
    weight: 3,
    sample: (world) =>
      fc.record({ clientId: anyDevice(world), email: mailbox(world) }),
    describe: () => ({}),
  }
);

export const requestEmailLinkAsProof = onDevice<EmailLinkArgs>(
  'requestEmailLinkAsProof',
  clientOf,
  {
    perform: (world, { email }, actor) =>
      requestEmailLinkFlow(world, actor, { email, prove: true }),
    weight: 7,
    enabled: (world) => asked(world).length > 0,
    sample: (world) =>
      fc.constantFrom(...asked(world)).chain((actor) =>
        fc.record({
          clientId: fc.constant(actor.id),
          email: anyOf([...(actor.pendingLink?.emails ?? []), ...world.cast]),
        })
      ),
    possible: (_world, _args, { pendingLink }) => pendingLink !== null,
    describe: (_world, _args, actor) => ({
      question: actor.pendingLink?.token ?? null,
    }),
  }
);

export const openEmailLinkNumber = onDevice<MailNumber>(
  'openEmailLinkNumber',
  clientOf,
  {
    perform: (world, { number }, actor) =>
      openEmailLinkFlow(
        world,
        actor,
        present(world.store.inbox.all()[number - 1], 'requested email link')
      ),
    weight: 4,
    enabled: ({ store }) => store.inbox.all().length > 0,
    sample: (world) =>
      fc.record({
        clientId: anyDevice(world),
        number: fc.integer({
          min: Math.max(1, world.store.inbox.all().length - 2),
          max: world.store.inbox.all().length,
        }),
      }),
    possible: ({ store }, { number }) => number <= store.inbox.all().length,
    describe: (world, { number }) => {
      const mail = world.store.inbox.all()[number - 1];
      if (mail === undefined) return {};
      const link = world.model.emailLinks.get(mail.token);
      return {
        kind: 'prove',
        proves: identityKey('email', mail.email),
        mail: mail.token,
        ...parkedOn(world, link?.pendingToken ?? null),
      };
    },
  }
);
