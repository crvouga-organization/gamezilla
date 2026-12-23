import type { ProviderStepArgs } from '@pkgs/auth-root-harness-ts/actions';
import {
  confirmPendingLink,
  declinePendingLink,
  linkProvider,
  prepareLink,
  signIn,
  signOut,
  signOutEverywhere,
  stealBearer,
  unlinkProvider,
} from '@pkgs/auth-root-harness-ts/actions';
import {
  openEmailLinkNumber,
  requestEmailLink,
  requestEmailLinkAsProof,
} from '@pkgs/auth-root-harness-ts/email-link-actions';
import { identityKey } from '@pkgs/auth-root-harness-ts/model';
import type { ActorState, AuthSurface } from '@pkgs/auth-root-harness-ts/types';
import { seenIdentity } from '@pkgs/auth-root-harness-ts/world';
import { defineAction } from '@pkgs/harness-root-shared-ts/define-action';
import type { Action } from '@pkgs/harness-root-shared-ts/effect';
import { gen } from '@pkgs/harness-root-shared-ts/fast-check';
import fc from 'fast-check';
import { SIGN_IN_EVENTS, SIGN_IN_TROUBLE } from './sign-in-events';
import { somebodyIsIn } from './sign-in-moments';
import {
  account,
  anyDevice,
  anyOf,
  asked,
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
  action: Action<AuthSurface, [A]>,
  deviceOf: (args: A) => string,
  how: {
    readonly describe: Described<A>;
    readonly sample?: (world: SignInWorld) => fc.Arbitrary<A>;
    readonly enabled?: (world: SignInWorld) => boolean;
    readonly possible?: (
      world: SignInWorld,
      args: A,
      actor: ActorState
    ) => boolean;
    readonly ticket?: TicketUse;
    readonly weight?: number | ((world: SignInWorld) => number);
  }
): Action<SignInWorld, [A]> {
  const given = how.sample;
  return defineAction<SignInWorld, [A]>({
    name: action.name,
    enabled: how.enabled ?? action.enabled,
    weight: how.weight ?? action.weight,
    ...(given === undefined
      ? action.sample === undefined
        ? {}
        : { sample: action.sample }
      : { sample: (world) => gen(given(world)) }),
    act: async (world, args) => {
      const id = deviceOf(args);
      const device = world.devices.get(id);
      const actor = world.clients.get(id);
      if (device === undefined || actor === undefined) return;
      await undertake(world, {
        device: id,
        unpredictable: how.ticket !== undefined && device.unsure,
        describe: async () => ({
          ...NO_ACT,
          device: id,
          ...(await how.describe(world, args, actor)),
        }),
        perform: async () => {
          actor.last = null;
          if (how.possible?.(world, args, actor) === false) return false;
          await action.act(world, args);
          if (how.ticket !== undefined)
            noteTicket(how.ticket, world, device, actor);
          return reportedSuccess(actor);
        },
      });
    },
  });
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

const SIGNING_IN = [
  onDevice(signIn, clientOf, {
    weight: 9,
    sample: (world) => atProvider(world, anyDevice(world)),
    describe: async (world, args) => ({
      kind: 'prove',
      proves: await provenBy(world, args),
    }),
  }),
  onDevice(confirmPendingLink, clientOf, {
    weight: 14,
    describe: async (world, args, actor) => ({
      kind: 'prove',
      proves: await provenBy(world, args),
      ...parkedOn(world, actor.pendingLink?.token ?? null),
    }),
  }),
  onDevice(declinePendingLink, itself, {
    weight: 7,
    describe: (world, _id, actor) => ({
      kind: 'separate',
      ...parkedOn(world, actor.pendingLink?.token ?? null),
    }),
  }),
  onDevice(requestEmailLink, clientOf, {
    weight: 3,
    sample: (world) =>
      fc.record({ clientId: anyDevice(world), email: mailbox(world) }),
    describe: () => ({}),
  }),
  onDevice(requestEmailLinkAsProof, clientOf, {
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
  }),
  onDevice(openEmailLinkNumber, clientOf, {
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
  }),
] as const;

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

const KEEPING = [
  onDevice(linkProvider, clientOf, {
    ticket: 'spent',
    weight: 5,
    enabled: somebodyIsIn,
    sample: (world) => atProvider(world, account(world)),
    describe: async (world, args) => ({
      kind: 'connect',
      proves: await provenBy(world, args),
    }),
  }),
  onDevice(prepareLink, itself, {
    ticket: 'prepared',
    enabled: somebodyIsIn,
    describe: () => ({}),
  }),
  onDevice(unlinkProvider, clientOf, {
    weight: 3,
    enabled: somebodyIsIn,
    sample: (world) =>
      fc.record({
        clientId: account(world),
        provider: fc.constantFrom('google', 'apple', 'email'),
      }),
    describe: (_world, { provider }) => ({ kind: 'remove', provider }),
  }),
  onDevice(signOut, itself, {
    weight: ({ server }) => (server.isExpected() ? 9 : 2),
    enabled: somebodyIsIn,
    sample: account,
    describe: () => ({ kind: 'sign-out' }),
  }),
  onDevice(signOutEverywhere, itself, {
    enabled: somebodyIsIn,
    describe: () => ({ kind: 'sign-out-everywhere' }),
  }),
  onDevice(stealBearer, ({ to }) => to, {
    enabled: somebodyIsIn,
    describe: (_world, { from }) => ({ kind: 'steal', from }),
  }),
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
