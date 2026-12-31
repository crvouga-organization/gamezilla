import { signInMethodsOffered } from '@platform/sign-in-inhouse-harness/email-link-reads';
import { migrateAuthSchema } from '@platform/sign-in-inhouse-harness/nodes';
import { requireActor } from '@platform/sign-in-inhouse-harness/types';
import type { ServerStop } from '@platform/sql-client-harness/server-trouble';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { gen } from '@platform/test-runtime-shared/fast-check';
import fc from 'fast-check';
import {
  appleAccountDeleted,
  appleConsentRevoked,
  appleRelayForwarding,
  clearProviderFaults,
  googleEmailChanged,
  outside,
  rotateProviderKeys,
  sample,
  setProviderFault,
  whileHeld,
} from './provider-events';
import { appleIsUsed, asked, hasStarted } from './sign-in-moments';
import { anyDevice, offline } from './sign-in-people';
import { type Act, NO_ACT } from './sign-in-record';
import type { Notice, RequestTrouble } from './sign-in-trouble';
import { type SignInWorld, undertake } from './sign-in-world';

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
export const CLOCK_OFFSETS = [-DAY_MS, -20 * MINUTE_MS, 0, DAY_MS] as const;

export async function deliverNotice(
  world: SignInWorld,
  notice: Notice
): Promise<void> {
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

export const startSigningIn = defineAction<SignInWorld, [string]>({
  name: 'startSigningIn',
  sample: sample(anyDevice),
  act: async (world, id) => {
    requireActor(world.clients, id).offered = await signInMethodsOffered(world);
  },
});

const migrateSchema = defineAction<SignInWorld>({
  name: 'migrateSchema',
  weight: 0.2,
  act: (world) =>
    outside(world, NO_ACT, () =>
      migrateAuthSchema(world.store.fabric, world.store.sql)
    ),
});

export const fetchAuth = defineAction<
  SignInWorld,
  [{ readonly path: string; readonly init?: RequestInit }]
>({
  name: 'fetchAuth',
  weight: 0.3,
  sample: () =>
    gen(
      fc.record({ path: fc.constantFrom('/auth/providers', '/auth/session') })
    ),
  act: async (world, { path, init }) => {
    await outside(world, NO_ACT, async () => {
      world.lastStatus = (await world.store.fetch(path, init)).status;
    });
  },
});

export const SIGN_IN_EVENTS = [
  appleConsentRevoked,
  appleAccountDeleted,
  appleRelayForwarding,
  googleEmailChanged,
  rotateProviderKeys,
  clearProviderFaults,
  startSigningIn,
  migrateSchema,
  fetchAuth,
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

export const setOnline = defineAction<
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
});

export const mailWorks = defineAction<SignInWorld, [boolean]>({
  name: 'mailWorks',
  weight: 0.4,
  sample: () => gen(fc.constantFrom(true, true, false)),
  act: ({ store }, works) => {
    store.mail.available = works;
  },
});

export const SIGN_IN_TROUBLE = [
  setProviderFault,
  setOnline,
  defineAction<SignInWorld, [RequestTrouble & { readonly device: string }]>({
    name: 'requestTrouble',
    weight: 2,
    sample: sample(requestTrouble),
    act: ({ devices }, { device, kind, at }) =>
      devices.get(device)?.link.expect({ kind, at }),
  }),
  defineAction<SignInWorld, ServerStop>({
    name: 'serverStops',
    weight: 2.5,
    sample: () => gen(oftenEarly(8, 24)),
    act: ({ server }, ...stop) => server.stopAt(...stop),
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
      world.trouble.restarts++;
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
        aheadMs: fc.constantFrom(...CLOCK_OFFSETS),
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
      if (notice !== undefined) await deliverNotice(world, notice);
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
      if (notice !== undefined) await deliverNotice(world, notice);
    },
  }),
  mailWorks,
] as const;
