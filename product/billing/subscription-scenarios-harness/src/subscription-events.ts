import { present } from '@platform/assert-shared/present';
import type { ServerStop } from '@platform/sql-client-harness/server-trouble';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { gen } from '@platform/test-runtime-shared/fast-check';
import type { HarnessBillingProvider } from '@product/test-world-harness/billing';
import { renewalChargedMs } from '@product/test-world-harness/billing';
import fc from 'fast-check';
import type { ProviderId, ProviderSubscription } from './provider-record';
import { isLive, PROVIDER_IDS, placeOf } from './provider-record';
import type { CallTrouble, Notice } from './provider-trouble';
import type { Weight } from './subscription-actions';
import { AT_PROVIDER, byPerson, liveOf } from './subscription-actions';
import type { Person, SubscriptionWorld } from './subscription-world';
import { deliver, passTime, undertake } from './subscription-world';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

const CARDS = {
  works: 'pm_card_visa',
  fails: 'pm_card_chargeCustomerFail',
} as const;

const PRICE_KEYS = ['subscription_monthly', 'subscription_yearly'] as const;

type AtProvider = (
  world: SubscriptionWorld,
  at: {
    readonly node: HarnessBillingProvider;
    readonly subscription: ProviderSubscription;
  }
) => Promise<void>;

function manage(
  name: string,
  weight: Weight,
  change: AtProvider,
  when: (subscription: ProviderSubscription) => boolean = () => true
) {
  return byPerson({
    name,
    weight,
    when: (world, person) => {
      const subscription = liveOf(world, person);
      return subscription !== null && when(subscription);
    },
    act: (world, person) =>
      undertake(world, `${person} at the provider`, async () => {
        const subscription = liveOf(world, person);
        const node =
          subscription === null
            ? undefined
            : world.nodes.get(subscription.provider);
        if (subscription === null || node === undefined) return AT_PROVIDER;
        await change(world, { node, subscription });
        world.state.record = null;
        return AT_PROVIDER;
      }),
  });
}

async function usesCard(
  { stripe }: HarnessBillingProvider,
  { customer, id }: ProviderSubscription,
  card: string
): Promise<void> {
  const method = await stripe.paymentMethods.attach(card, { customer });
  await stripe.customers.update(customer, {
    invoice_settings: { default_payment_method: method.id },
  });
  await stripe.subscriptions.update(id, {
    default_payment_method: method.id,
  });
}

function isBelowTheLeastCharge(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'amount_too_small'
  );
}

const newCard: AtProvider = async (_world, { node, subscription }) => {
  const { stripe } = node;
  await usesCard(node, subscription, CARDS.works);
  const { data: unpaid } = await stripe.invoices.list({
    subscription: subscription.id,
    status: 'open',
    limit: 100,
  });
  for (const { id } of unpaid.toReversed())
    await stripe.invoices
      .pay(present(id, 'the id of an open invoice'))
      .catch((error: unknown) => {
        if (!isBelowTheLeastCharge(error)) throw error;
      });
};

const switchBillingInterval: AtProvider = async (
  _world,
  { node, subscription }
) => {
  const next = PRICE_KEYS.find(
    (priceKey) => priceKey !== subscription.priceKey
  );
  const { data } = await node.stripe.prices.list({
    lookup_keys: [next ?? PRICE_KEYS[0]],
    limit: 1,
  });
  const price = data[0]?.id;
  if (price === undefined) return;
  await node.stripe.subscriptions
    .update(subscription.id, {
      items: [{ id: subscription.item, price }],
      proration_behavior: 'always_invoice',
    })
    .catch(() => undefined);
};

async function lastPaymentOf(
  { stripe }: HarnessBillingProvider,
  subscription: string
): Promise<string | null> {
  const { data: invoices } = await stripe.invoices.list({
    subscription,
    status: 'paid',
    limit: 100,
  });
  const invoice = invoices.find(({ amount_paid: paid }) => paid > 0)?.id;
  if (invoice === undefined) return null;
  const { data: payments } = await stripe.invoicePayments.list({ invoice });
  const intent = payments[0]?.payment.payment_intent ?? null;
  return typeof intent === 'string' ? intent : (intent?.id ?? null);
}

const refund: AtProvider = async (world, { node, subscription }) => {
  const intent = await lastPaymentOf(node, subscription.id);
  if (intent === null) return;
  await node.stripe.refunds.create({ payment_intent: intent });
  await world.pause();
  await node.stripe.subscriptions.cancel(subscription.id);
  world.facts.refunded.add(placeOf(subscription));
};

function hasPaid(world: SubscriptionWorld, person: Person): boolean {
  const { state } = world;
  const one = liveOf(world, person);
  return (
    state.last?.truth.charges.some(
      ({ customer, refunded }) => customer === one?.customer && refunded === 0
    ) ?? false
  );
}

const failing = new WeakMap<SubscriptionWorld, Set<string>>();

function failingCards(world: SubscriptionWorld): Set<string> {
  const known = failing.get(world) ?? new Set<string>();
  failing.set(world, known);
  return known;
}

export const AT_PROVIDER_ACTIONS = [
  manage('cancelNow', 2, async (_world, { node, subscription }) => {
    await node.stripe.subscriptions.cancel(subscription.id);
  }),
  manage(
    'cancelAtPeriodEnd',
    3,
    async (_world, { node, subscription }) => {
      await node.stripe.subscriptions.update(subscription.id, {
        cancel_at_period_end: true,
      });
    },
    ({ endsAtPeriodEnd }) => !endsAtPeriodEnd
  ),
  manage(
    'renewAgain',
    3,
    async (_world, { node, subscription }) => {
      await node.stripe.subscriptions.update(subscription.id, {
        cancel_at_period_end: false,
      });
    },
    ({ endsAtPeriodEnd }) => endsAtPeriodEnd
  ),
  manage('switchBillingInterval', 3, switchBillingInterval),
  manage('cardStopsWorking', 3, async (world, { node, subscription }) => {
    await usesCard(node, subscription, CARDS.fails);
    failingCards(world).add(placeOf(subscription));
  }),
  manage(
    'newCard',
    (world, person) => {
      const subscription = liveOf(world, person);
      if (subscription === null) return 0;
      return failingCards(world).has(placeOf(subscription)) ? 5 : 0.5;
    },
    async (world, at) => {
      await newCard(world, at);
      failingCards(world).delete(placeOf(at.subscription));
    }
  ),
  manage('refund', (world, person) => (hasPaid(world, person) ? 5 : 0), refund),
] as const;

async function arrive(
  world: SubscriptionWorld,
  notice: Notice,
  repeat?: number
): Promise<void> {
  const { notices } = world;
  await undertake(world, placeOf(notice), async () => {
    const repeated = notices.handled.includes(notice);
    const cutShort = notices.cutShort.has(notice);
    const handled = await deliver(world, notice, repeat);
    return { kind: 'notice', notice, handled, repeated, cutShort };
  });
}

function nextPeriodEndMs({ state }: SubscriptionWorld): number | null {
  const ends = state.last?.truth.subscriptions
    .filter(isLive)
    .map(({ periodEndMs }) => periodEndMs);
  return ends === undefined || ends.length === 0 ? null : Math.min(...ends);
}

const anyPlace = () => gen(fc.nat({ max: 5 }));

export const EVENTS = [
  defineAction<SubscriptionWorld, [number]>({
    name: 'periodEnds',
    weight: 5,
    enabled: (world) => nextPeriodEndMs(world) !== null,
    sample: () => gen(fc.constantFrom(-HOUR_MS, HOUR_MS, 25 * HOUR_MS)),
    act: async (world, laterMs) => {
      const endMs = nextPeriodEndMs(world);
      if (endMs === null) return;
      const ahead = renewalChargedMs(endMs) + laterMs - world.now();
      if (ahead > 0) await passTime(world, ahead);
    },
  }),
  defineAction<SubscriptionWorld, [number]>({
    name: 'daysPass',
    weight: 4,
    enabled: ({ state }) => (state.last?.truth.subscriptions.length ?? 0) > 0,
    sample: () => gen(fc.constantFrom(1, 6, 7, 8, 31)),
    act: (world, days) => passTime(world, days * DAY_MS),
  }),
  defineAction<SubscriptionWorld, [ProviderId]>({
    name: 'teamSwitchesProvider',
    weight: 1.5,
    sample: ({ nodes }) => {
      const { id } = nodes.checkout();
      return gen(fc.constantFrom(...PROVIDER_IDS.filter((one) => one !== id)));
    },
    act: async ({ nodes }, id) => {
      await nodes.switchCheckout(id);
    },
  }),
  defineAction<SubscriptionWorld, [number]>({
    name: 'noticeArrives',
    weight: 12,
    enabled: ({ notices }) => notices.waiting.length > 0,
    sample: anyPlace,
    act: async (world, place) => {
      const { waiting } = world.notices;
      const notice = waiting[place % Math.max(1, waiting.length)];
      if (notice !== undefined) await arrive(world, notice);
    },
  }),
  defineAction<SubscriptionWorld, [number]>({
    name: 'noticeRepeats',
    weight: 5,
    enabled: ({ notices }) => notices.handled.length > 0,
    sample: anyPlace,
    act: async (world, back) => {
      const { handled } = world.notices;
      const notice = handled.at(-1 - (back % Math.max(1, handled.length)));
      if (notice !== undefined) await arrive(world, notice, back);
    },
  }),
] as const;

type Outage = { readonly provider: ProviderId; readonly down: boolean };

export function outages({ calls, nodes }: SubscriptionWorld): Outage[] {
  return PROVIDER_IDS.flatMap((provider) => {
    const node = nodes.get(provider);
    return node ? [{ provider, down: !calls.down.has(node.netNode) }] : [];
  });
}

export const TROUBLE = [
  defineAction<SubscriptionWorld, [boolean]>({
    name: 'noticesHeld',
    weight: 3,
    sample: ({ notices }) => gen(fc.constant(!notices.held)),
    act: ({ notices }, held) => {
      notices.held = held;
    },
  }),
  defineAction<SubscriptionWorld, [CallTrouble]>({
    name: 'callTrouble',
    weight: 3,
    sample: () =>
      gen(
        fc.record({
          kind: fc.constantFrom<CallTrouble['kind']>(
            'refused',
            'never-arrives',
            'answer-is-lost'
          ),
          at: fc.integer({ min: 1, max: 9 }),
        })
      ),
    act: ({ calls }, trouble) => calls.expect(trouble),
  }),
  defineAction<SubscriptionWorld, [Outage]>({
    name: 'providerUnreachable',
    weight: 2,
    sample: (world) => gen(fc.constantFrom(...outages(world))),
    act: ({ calls, nodes }, { provider, down }) => {
      const place = nodes.get(provider)?.netNode;
      if (place === undefined) return;
      if (down) calls.down.add(place);
      else calls.down.delete(place);
    },
  }),
  defineAction<SubscriptionWorld, ServerStop>({
    name: 'serverStops',
    weight: 3,
    sample: () => gen(fc.integer({ min: 1, max: 24 })),
    act: ({ stops }, ...stop) => stops.stopAt(...stop),
  }),
] as const;
