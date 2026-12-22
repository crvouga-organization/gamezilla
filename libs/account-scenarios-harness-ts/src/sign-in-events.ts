import {
  clearProviderFaults,
  googleEmailChanged,
  rotateProviderKeys,
  setProviderFault,
} from '@pkgs/auth-root-harness-ts/actions';
import { identityKey } from '@pkgs/auth-root-harness-ts/model';
import {
  accountAt,
  NO_PROVIDER_FAULTS,
} from '@pkgs/auth-root-harness-ts/providers';
import type { AuthSurface } from '@pkgs/auth-root-harness-ts/types';
import { grantOf } from '@pkgs/auth-root-harness-ts/world';
import {
  appleAccountDeletedFlow,
  appleConsentRevokedFlow,
  appleRelayForwardingFlow,
} from '@pkgs/auth-root-harness-ts/world-flows';
import { OAUTH_PROVIDER_IDS } from '@pkgs/auth-root-shared-ts/sign-in-method';
import { defineAction } from '@pkgs/harness-root-shared-ts/define-action';
import type { Action } from '@pkgs/harness-root-shared-ts/effect';
import { gen } from '@pkgs/harness-root-shared-ts/fast-check';
import fc from 'fast-check';
import { appleIsUsed, hasStarted, somebodyCame } from './sign-in-moments';
import {
  anyDevice,
  asked,
  knownPeople,
  offline,
  somebody,
} from './sign-in-people';
import type { Act } from './sign-in-record';
import { NO_ACT } from './sign-in-record';
import type { Notice, RequestTrouble } from './sign-in-trouble';
import type { SignInWorld } from './sign-in-world';
import { undertake } from './sign-in-world';

const CHANGING_A_SETTING_MS = 2_000;
const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

function sample<T>(arbitrary: (world: SignInWorld) => fc.Arbitrary<T>) {
  return (world: SignInWorld) => gen(arbitrary(world));
}

async function outside(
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
    () => appleRelayForwardingFlow(world, email, forwarding),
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

async function deliver(world: SignInWorld, notice: Notice): Promise<void> {
  const about: Act = world.notices.handled.has(notice)
    ? { ...NO_ACT, kind: 'repeated-notice' }
    : notice.about;
  await undertake(world, {
    device: null,
    unpredictable: true,
    describe: () => about,
    perform: async () => {
      await world.notices.deliver(notice);
      return false;
    },
  });
}

const whileHeld =
  (held: number, otherwise: number) =>
  ({ notices }: SignInWorld): number =>
    notices.holds() ? held : otherwise;

function outsideAction<A>(
  action: Action<AuthSurface, [A]>,
  enabled: (world: SignInWorld) => boolean = () => true
): Action<SignInWorld, [A]> {
  return defineAction<SignInWorld, [A]>({
    name: action.name,
    weight: action.weight,
    enabled,
    ...(action.sample === undefined ? {} : { sample: action.sample }),
    act: (world, args) =>
      outside(world, NO_ACT, async () => {
        world.notices.concerning(NO_ACT);
        await action.act(world, args);
      }),
  });
}

export const SIGN_IN_EVENTS = [
  defineAction<SignInWorld, [string]>({
    name: 'appleConsentRevoked',
    weight: whileHeld(12, 3),
    enabled: appleIsUsed,
    sample: sample(appleEmail),
    act: (world, email) =>
      atApple(world, email, {
        kind: 'consent-ended',
        tell: appleConsentRevokedFlow,
      }),
  }),
  defineAction<SignInWorld, [string]>({
    name: 'appleAccountDeleted',
    weight: whileHeld(2, 0.6),
    enabled: appleIsUsed,
    sample: sample(appleEmail),
    act: (world, email) =>
      atApple(world, email, {
        kind: 'apple-account-deleted',
        tell: appleAccountDeletedFlow,
      }),
  }),
  defineAction<
    SignInWorld,
    [{ readonly email: string; readonly forwarding: boolean }]
  >({
    name: 'appleRelayForwarding',
    weight: whileHeld(12, 1.5),
    enabled: appleIsUsed,
    sample: sample((world) =>
      fc.record({ email: somebody(world, 'apple'), forwarding: fc.boolean() })
    ),
    act: (world, { email, forwarding }) =>
      forwardsMail(world, email, forwarding),
  }),
  outsideAction(googleEmailChanged, somebodyCame),
  outsideAction(rotateProviderKeys, somebodyCame),
  outsideAction(clearProviderFaults, ({ store }) =>
    OAUTH_PROVIDER_IDS.some(
      (id) => store.idps[id].faults() !== NO_PROVIDER_FAULTS
    )
  ),
  defineAction<SignInWorld, [number]>({
    name: 'timePasses',
    weight: 1.5,
    enabled: hasStarted,
    sample: () =>
      gen(
        fc.constantFrom(11 * MINUTE_MS, 29 * DAY_MS, 30 * DAY_MS, 2 * DAY_MS)
      ),
    act: (world, ms) => world.session.advanceTime(ms),
  }),
  defineAction<SignInWorld, [number]>({
    name: 'answersLater',
    weight: 5,
    enabled: (world) => asked(world).length > 0 || hasFreshLink(world),
    sample: () => gen(fc.constantFrom(9, 10, 11).map((n) => n * MINUTE_MS)),
    act: (world, ms) => world.session.advanceTime(ms),
  }),
] as const;

function hasFreshLink({ model }: SignInWorld): boolean {
  return [...model.emailLinks.values()].some(({ spent }) => !spent);
}

const oftenEarly = (early: number, last: number) =>
  fc.oneof(
    { weight: 2, arbitrary: fc.integer({ min: 1, max: early }) },
    { weight: 1, arbitrary: fc.integer({ min: early + 1, max: last }) }
  );

const requestTrouble = (world: SignInWorld) =>
  fc.record({
    device: anyDevice(world),
    kind: fc.constantFrom<RequestTrouble['kind']>(
      'never-arrives',
      'answer-is-lost'
    ),
    at: oftenEarly(3, 9),
  });

function cameBack({ notices, trouble }: SignInWorld): boolean {
  const inUse = new Set(trouble.last?.open.values() ?? []);
  return notices.sent.some(({ about }) => {
    const method = trouble.last?.methods.get(about.proves ?? '');
    return method !== undefined && inUse.has(method.account);
  });
}

export const SIGN_IN_TROUBLE = [
  outsideAction(setProviderFault),
  defineAction<
    SignInWorld,
    [{ readonly clientId: string; readonly online: boolean }]
  >({
    name: 'setOnline',
    weight: 1,
    sample: sample((world) =>
      fc.record({
        clientId: fc.oneof(anyDevice(world), offline(world)),
        online: fc.boolean(),
      })
    ),
    act: ({ clients }, { clientId, online }) => {
      const actor = clients.get(clientId);
      if (actor !== undefined) actor.online = online;
    },
  }),
  defineAction<SignInWorld, [RequestTrouble & { readonly device: string }]>({
    name: 'requestTrouble',
    weight: 2,
    sample: sample(requestTrouble),
    act: ({ devices }, { device, kind, at }) =>
      devices.get(device)?.link.expect({ kind, at }),
  }),
  defineAction<SignInWorld, [number]>({
    name: 'serverStops',
    weight: 2.5,
    sample: () => gen(oftenEarly(8, 24)),
    act: ({ server }, statement) => server.stopAt(statement),
  }),
  defineAction<SignInWorld, [string]>({
    name: 'appRestarts',
    weight: 1,
    enabled: hasStarted,
    sample: sample((world) => fc.oneof(anyDevice(world), offline(world))),
    act: (world, id) => {
      const device = world.devices.get(id);
      const actor = world.clients.get(id);
      if (device === undefined || actor === undefined) return;
      device.unsure = device.clock.aheadMs !== 0;
      const { online, bearer } = actor;
      const reopened = world.start(id, device);
      reopened.online = online;
      reopened.bearer = bearer;
      world.clients.set(id, reopened);
      world.trouble.unseen = true;
    },
  }),
  defineAction<
    SignInWorld,
    [{ readonly device: string; readonly aheadMs: number }]
  >({
    name: 'wrongClock',
    weight: 0.7,
    enabled: hasStarted,
    sample: sample((world) =>
      fc.record({
        device: anyDevice(world),
        aheadMs: fc.constantFrom(-DAY_MS, -20 * MINUTE_MS, 0, DAY_MS),
      })
    ),
    act: ({ devices }, { device, aheadMs }) => {
      const known = devices.get(device);
      if (known === undefined) return;
      known.clock.aheadMs = aheadMs;
      known.unsure = true;
    },
  }),
  defineAction<SignInWorld, [boolean]>({
    name: 'appleHoldsNotices',
    weight: whileHeld(1, 6),
    enabled: appleIsUsed,
    sample: () => gen(fc.constantFrom(true, true, false)),
    act: ({ notices }, held) => notices.hold(held),
  }),
  defineAction<SignInWorld, [number]>({
    name: 'appleDeliversLate',
    weight: 25,
    enabled: ({ notices }) => notices.waiting.length > 0,
    sample: () => gen(fc.nat({ max: 3 })),
    act: async (world, index) => {
      const { waiting } = world.notices;
      const [notice] = waiting.splice(index % Math.max(1, waiting.length), 1);
      if (notice !== undefined) await deliver(world, notice);
    },
  }),
  defineAction<SignInWorld, [number]>({
    name: 'appleRepeats',
    weight: (world) => (cameBack(world) ? 16 : 2),
    enabled: ({ notices }) => notices.sent.length > 0,
    sample: () => gen(fc.nat({ max: 3 })),
    act: async (world, back) => {
      const { sent } = world.notices;
      const notice = sent.at(-1 - (back % Math.max(1, sent.length)));
      if (notice !== undefined) await deliver(world, notice);
    },
  }),
  defineAction<SignInWorld, [boolean]>({
    name: 'mailWorks',
    weight: 0.4,
    sample: () => gen(fc.constantFrom(true, true, false)),
    act: ({ store }, works) => {
      store.mail.available = works;
    },
  }),
] as const;
