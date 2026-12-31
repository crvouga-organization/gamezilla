import { present } from '@platform/assert-shared/present';
import {
  linkFlow,
  prepareLinkFlow,
  signOutEverywhereFlow,
  signOutFlow,
  stealBearerFlow,
  unlinkFlow,
} from '@platform/sign-in-inhouse-harness/account-flows';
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
import {
  connectPasskeyFlow,
  createPasskeyAccountFlow,
  lastPasskeyOf,
  recoverWithCodeFlow,
  recoveryCodeTold,
  renewRecoveryCodeFlow,
  signInWithPasskeyFlow,
} from '@platform/sign-in-inhouse-harness/passkey-flows';
import { seenIdentity } from '@platform/sign-in-inhouse-harness/provider-grants';
import type { ActorState } from '@platform/sign-in-inhouse-harness/types';
import { requireActor } from '@platform/sign-in-inhouse-harness/types';
import type { SignInMethodId } from '@platform/sign-in-shared/sign-in-method';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import type { Action } from '@platform/test-runtime-shared/effect';
import { gen } from '@platform/test-runtime-shared/fast-check';
import fc from 'fast-check';
import { recoveryCodesTold } from './sign-in-codes';
import { SIGN_IN_EVENTS, SIGN_IN_TROUBLE } from './sign-in-events';
import {
  asked,
  somebodyIsIn,
  somebodyKeepsAPasskey,
  somebodyWasToldACode,
} from './sign-in-moments';
import type { ProviderStepArgs } from './sign-in-people';
import {
  account,
  anyDevice,
  anyOf,
  arbConfirmStep,
  atProvider,
  mailbox,
} from './sign-in-people';
import type { Act } from './sign-in-record';
import { NO_ACT } from './sign-in-record';
import type { Device, SignInWorld } from './sign-in-world';
import { undertake } from './sign-in-world';

type Described<A> = (
  world: SignInWorld,
  args: A,
  actor: ActorState
) => Promise<Partial<Act>> | Partial<Act>;

type TicketUse = 'prepared' | 'spent';

function noteTicket(
  use: TicketUse,
  { trouble: { round } }: SignInWorld,
  device: Device,
  actor: ActorState
): void {
  const answer = actor.last?.kind;
  if (use === 'spent' && (answer === 'ok' || answer === 'error')) {
    actor.ticket = null;
    device.unsure = device.clock.aheadMs !== 0;
    return;
  }
  const isAlone = round?.busy.size === 1 && !round.disturbed;
  if (!isAlone) device.unsure = true;
}

function onDevice<A>(
  name: string,
  deviceOf: (args: A) => string,
  how: {
    readonly describe: Described<A>;
    readonly perform: (
      world: SignInWorld,
      args: A,
      actor: ActorState
    ) => Promise<void>;
    readonly sample: (world: SignInWorld) => fc.Arbitrary<A>;
    readonly enabled?: (world: SignInWorld) => boolean;
    readonly possible?: (
      world: SignInWorld,
      args: A,
      actor: ActorState
    ) => boolean;
    readonly registers?: true;
    readonly ticket?: TicketUse;
    readonly weight?: number | ((world: SignInWorld) => number);
  }
): Action<SignInWorld, [A]> {
  return defineAction<SignInWorld, [A]>({
    name,
    ...(how.enabled === undefined ? {} : { enabled: how.enabled }),
    weight: how.weight ?? 1,
    sample: (world) => gen(how.sample(world)),
    act: async (world, args) => {
      const id = deviceOf(args);
      const device = world.devices.get(id);
      const actor = world.clients.get(id);
      if (device === undefined || actor === undefined) return;
      const kept = lastPasskeyOf(actor);
      await undertake(world, {
        device: id,
        ...(how.registers === true
          ? { amend: () => registered(actor, kept) }
          : {}),
        unpredictable: how.ticket !== undefined && device.unsure,
        describe: async () => ({
          ...NO_ACT,
          device: id,
          ...(await how.describe(world, args, actor)),
        }),
        perform: async () => {
          actor.last = null;
          if (how.possible?.(world, args, actor) === false) return false;
          await how.perform(world, args, actor);
          if (how.ticket !== undefined)
            noteTicket(how.ticket, world, device, actor);
          return reportedSuccess(actor);
        },
      });
    },
  });
}

function passkeyKey(id: string | null): string | null {
  return id === null ? null : identityKey('passkey', id);
}

function registered(actor: ActorState, before: string | null): Partial<Act> {
  const now = lastPasskeyOf(actor);
  return {
    ...(now === before ? {} : { proves: passkeyKey(now) }),
    told: reportedSuccess(actor) ? recoveryCodeTold(actor) : null,
  };
}

function reportedSuccess({ last }: ActorState): boolean {
  return last?.kind === 'ok';
}

async function provenBy(
  { store, proofs }: SignInWorld,
  { provider, answers }: ProviderStepArgs
): Promise<string | null> {
  const place = `${provider} ${answers.email}`;
  const known = proofs.get(place);
  if (known !== undefined) return known;
  const seen = await seenIdentity(store, provider, answers);
  const proof = seen === null ? null : identityKey(seen.provider, seen.sub);
  proofs.set(place, proof);
  return proof;
}

function parkedOn(
  { model }: SignInWorld,
  token: string | null
): Pick<Act, 'joins' | 'question'> {
  const parked = token === null ? undefined : model.pendings.get(token);
  return {
    question: token,
    joins:
      parked === undefined
        ? null
        : identityKey(parked.identity.provider, parked.identity.sub),
  };
}

const clientOf = ({ clientId }: { readonly clientId: string }) => clientId;
const itself = (id: string) => id;

type EmailLinkArgs = { readonly clientId: string; readonly email: string };
type MailNumber = { readonly clientId: string; readonly number: number };
type RemoveMethod = {
  readonly clientId: string;
  readonly provider: SignInMethodId;
};
type Theft = { readonly from: string; readonly to: string };

export const signIn = onDevice<ProviderStepArgs>('signIn', clientOf, {
  perform: (world, { provider, answers }, actor) =>
    signInFlow(world, actor, provider, answers),
  weight: 11,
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
    weight: 9,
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

type PasskeyUse = { readonly clientId: string; readonly keptBy: string };
type CodeUse = { readonly clientId: string; readonly nth: number };

export const createPasskeyAccount = onDevice<string>(
  'createPasskeyAccount',
  itself,
  {
    perform: (world, _id, actor) => createPasskeyAccountFlow(world, actor),
    weight: 2,
    sample: anyDevice,
    describe: () => ({ kind: 'prove' }),
    registers: true,
  }
);

export const signInWithPasskey = onDevice<PasskeyUse>(
  'signInWithPasskey',
  clientOf,
  {
    perform: (world, { keptBy }, actor) =>
      signInWithPasskeyFlow(world, actor, requireActor(world.clients, keptBy)),
    weight: 3,
    enabled: somebodyKeepsAPasskey,
    sample: (world) =>
      fc.record({ clientId: anyDevice(world), keptBy: anyDevice(world) }),
    describe: (world, { keptBy }) => ({
      kind: 'prove',
      proves: passkeyKey(lastPasskeyOf(requireActor(world.clients, keptBy))),
    }),
  }
);

export const connectPasskey = onDevice<string>('connectPasskey', itself, {
  perform: (world, _id, actor) => connectPasskeyFlow(world, actor),
  weight: 1.5,
  enabled: somebodyIsIn,
  sample: account,
  describe: () => ({ kind: 'connect' }),
  registers: true,
});

function codeTold(world: SignInWorld, nth: number): string | null {
  return recoveryCodesTold(world).at(-nth) ?? null;
}

export const recoverWithCode = onDevice<CodeUse>('recoverWithCode', clientOf, {
  perform: async (world, { nth }, actor) =>
    recoverWithCodeFlow(
      world,
      actor,
      present(codeTold(world, nth), 'recovery code somebody was told')
    ),
  weight: 2,
  enabled: somebodyWasToldACode,
  sample: (world) =>
    fc.record({
      clientId: anyDevice(world),
      nth: fc.integer({ min: 1, max: 3 }),
    }),
  possible: (world, { nth }) => codeTold(world, nth) !== null,
  describe: (world, { nth }) => ({
    kind: 'recover',
    code: codeTold(world, nth),
  }),
  registers: true,
});

export const renewRecoveryCode = onDevice<string>('renewRecoveryCode', itself, {
  perform: (world, _id, actor) => renewRecoveryCodeFlow(world, actor),
  weight: 0.7,
  enabled: somebodyKeepsAPasskey,
  sample: account,
  describe: () => ({}),
  registers: true,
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
