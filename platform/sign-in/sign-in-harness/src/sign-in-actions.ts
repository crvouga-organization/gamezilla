import { present } from '@platform/assert-shared/present';
import {
  linkFlow,
  prepareLinkFlow,
  signOutEverywhereFlow,
  signOutFlow,
  stealBearerFlow,
  unlinkFlow,
} from '@platform/sign-in-inhouse-harness/account-flows';
import { openEmailLinkFlow } from '@platform/sign-in-inhouse-harness/email-link-flows';
import { identityKey } from '@platform/sign-in-inhouse-harness/model';
import { requireActor } from '@platform/sign-in-inhouse-harness/types';
import type { SignInMethodId } from '@platform/sign-in-shared/sign-in-method';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { gen } from '@platform/test-runtime-shared/fast-check';
import fc from 'fast-check';
import {
  confirmPendingLink,
  declinePendingLink,
  requestEmailLink,
  requestEmailLinkAsProof,
  signIn,
} from './authentication-attempts';
import {
  clientOf,
  itself,
  onDevice,
  parkedOn,
  provenBy,
} from './device-actions';
import {
  connectPasskey,
  createPasskeyAccount,
  recoverWithCode,
  renewRecoveryCode,
  signInWithPasskey,
} from './passkey-actions';
import { SIGN_IN_EVENTS, SIGN_IN_TROUBLE } from './sign-in-events';
import { somebodyIsIn } from './sign-in-moments';
import {
  account,
  anyDevice,
  atProvider,
  type ProviderStepArgs,
} from './sign-in-people';
import { NO_ACT } from './sign-in-record';
import { type SignInWorld, undertake } from './sign-in-world';

type MailNumber = { readonly clientId: string; readonly number: number };
type RemoveMethod = {
  readonly clientId: string;
  readonly provider: SignInMethodId;
};
type Theft = { readonly from: string; readonly to: string };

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

const eraseAccount = defineAction<SignInWorld, [string]>({
  name: 'eraseAccount',
  weight: 0.7,
  enabled: somebodyIsIn,
  sample: (world) => gen(account(world)),
  act: async (world, id) => {
    const actor = world.clients.get(id);
    if (actor === undefined) return;
    await undertake(world, {
      device: id,
      unpredictable: true,
      describe: () => ({ ...NO_ACT, kind: 'erase', device: id }),
      perform: async () => {
        const token = await actor.bearerStore.read();
        const { server, sql } = world.store;
        const session =
          token === null ? null : await server.verifySessionToken(token);
        if (session === null || !actor.online) return false;
        await world.turnstile.pause();
        await sql.transaction((tx) =>
          server.deleteUser(session.externalUserId, tx)
        );
        await actor.port.signOut().catch(() => undefined);
        actor.bearer = null;
        return true;
      },
    });
  },
});

export const linkProvider = onDevice<ProviderStepArgs>(
  'linkProvider',
  clientOf,
  {
    perform: (world, { provider, answers }, actor) =>
      linkFlow(world, actor, provider, answers),
    ticket: 'spent',
    weight: 5,
    enabled: somebodyIsIn,
    sample: (world) => atProvider(world, account(world)),
    describe: async (world, args) => ({
      kind: 'connect',
      proves: await provenBy(world, args),
    }),
  }
);

export const prepareLink = onDevice<string>('prepareLink', itself, {
  perform: (world, _id, actor) => prepareLinkFlow(world, actor),
  sample: account,
  ticket: 'prepared',
  enabled: somebodyIsIn,
  describe: () => ({}),
});

export const unlinkProvider = onDevice<RemoveMethod>(
  'unlinkProvider',
  clientOf,
  {
    perform: (world, { provider }, actor) => unlinkFlow(world, actor, provider),
    weight: 3,
    enabled: somebodyIsIn,
    sample: (world) =>
      fc.record({
        clientId: account(world),
        provider: fc.constantFrom('google', 'apple', 'email', 'passkey'),
      }),
    describe: (_world, { provider }) => ({ kind: 'remove', provider }),
  }
);

export const signOut = onDevice<string>('signOut', itself, {
  perform: (world, _id, actor) => signOutFlow(world, actor),
  weight: ({ server }) => (server.isExpected() ? 9 : 2),
  enabled: somebodyIsIn,
  sample: account,
  describe: () => ({ kind: 'sign-out' }),
});

export const signOutEverywhere = onDevice<string>('signOutEverywhere', itself, {
  perform: (world, _id, actor) => signOutEverywhereFlow(world, actor),
  sample: account,
  enabled: somebodyIsIn,
  describe: () => ({ kind: 'sign-out-everywhere' }),
});

export const stealBearer = onDevice<Theft>('stealBearer', ({ to }) => to, {
  perform: async (world, { from, to }, actor) => {
    if (from !== to)
      await stealBearerFlow(world, requireActor(world.clients, from), actor);
  },
  weight: 0.5,
  sample: (world) =>
    fc.record({ from: anyDevice(world), to: anyDevice(world) }),
  enabled: somebodyIsIn,
  describe: (_world, { from }) => ({ kind: 'steal', from }),
});

const SIGNING_IN = [
  signIn,
  confirmPendingLink,
  declinePendingLink,
  requestEmailLink,
  requestEmailLinkAsProof,
  openEmailLinkNumber,
  createPasskeyAccount,
  signInWithPasskey,
  recoverWithCode,
] as const;
const KEEPING = [
  linkProvider,
  prepareLink,
  connectPasskey,
  renewRecoveryCode,
  unlinkProvider,
  signOut,
  signOutEverywhere,
  stealBearer,
  eraseAccount,
] as const;

export const SIGN_IN_ACTIONS = [
  ...SIGNING_IN,
  ...KEEPING,
  ...SIGN_IN_EVENTS,
  ...SIGN_IN_TROUBLE,
] as const;

export const OVERLAPPING_SIGN_IN: readonly string[] = [
  ...SIGNING_IN,
  ...KEEPING,
].map(({ name }) => name);
