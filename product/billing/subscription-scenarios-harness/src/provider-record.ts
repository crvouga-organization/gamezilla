import { openMemorySqliteStorage } from '@platform/sync-engine-harness/memory-sqlite-storage';
import {
  createNotificationGate,
  SUPPRESS_EVERY_NOTIFICATION,
} from '@platform/test-runtime-shared/notification-policy';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import { SUBSCRIPTION_OFFER } from '@product/billing-shared/subscription-offer';
import type {
  HarnessBillingProvider,
  HarnessBillingProviders,
} from '@product/test-world-harness/billing';
import { openHarnessBillingProviders } from '@product/test-world-harness/billing';

export const PROVIDER_IDS = ['stripe', 'stripe-second'] as const;

export type ProviderId = (typeof PROVIDER_IDS)[number];

type Standing = 'trialing' | 'active' | 'delinquent' | 'incomplete' | 'ended';

export type ProviderSubscription = {
  readonly provider: string;
  readonly id: string;
  readonly item: string;
  readonly customer: string;
  readonly account: string;
  readonly standing: Standing;
  readonly periodEndMs: number;
  readonly endedAtMs: number | null;
  readonly endsAtPeriodEnd: boolean;
  readonly priceKey: string | null;
};

type ProviderCharge = {
  readonly id: string;
  readonly provider: string;
  readonly customer: string;
  readonly amount: number;
  readonly refunded: number;
};

export type ProviderRecord = {
  readonly subscriptions: readonly ProviderSubscription[];
  readonly charges: readonly ProviderCharge[];
  readonly customers: ReadonlyMap<string, string>;
  readonly credits: ReadonlyMap<string, number>;
};

const STANDINGS: Readonly<Record<string, Standing>> = {
  trialing: 'trialing',
  active: 'active',
  past_due: 'delinquent',
  incomplete: 'incomplete',
};

async function stopDelivering({
  stripe,
}: HarnessBillingProvider): Promise<void> {
  const { data } = await stripe.webhookEndpoints.list();
  for (const { id } of data)
    await stripe.webhookEndpoints.update(id, { disabled: true });
}

async function deliveringNothing(
  opened: HarnessBillingProviders
): Promise<HarnessBillingProviders> {
  await stopDelivering(opened.checkout());
  return {
    ...opened,
    switchCheckout: async (id) => {
      const isNew = opened.get(id) === undefined;
      const node = await opened.switchCheckout(id);
      if (isNew) await stopDelivering(node);
      return node;
    },
  };
}

export async function openPaymentProviders(
  session: Session,
  now: () => number
): Promise<{
  readonly nodes: HarnessBillingProviders;
  readonly tick: () => void;
}> {
  const ticks: (() => void)[] = [];
  const { timers } = session.ports;
  const notifications = createNotificationGate({ timers });
  notifications.setPolicy(SUPPRESS_EVERY_NOTIFICATION);
  const opened = await openHarnessBillingProviders({
    openStorage: () => {
      const { storage, close } = openMemorySqliteStorage();
      session.onDispose(close);
      return storage;
    },
    offer: SUBSCRIPTION_OFFER,
    clock: { now },
    timers: {
      ...timers,
      setInterval: (run) => ticks.push(run),
      clearInterval: () => undefined,
    },
    toApi: () => () => Promise.resolve(new Response(null, { status: 503 })),
    notifications,
  });
  if (opened === null) throw new Error('the offer opens no payment provider');
  const nodes = await deliveringNothing(opened);
  session.onDispose(async () => {
    notifications.dispose();
    await nodes.dispose();
  });
  return {
    nodes,
    tick: () => {
      for (const tick of ticks) tick();
    },
  };
}

function idOf(
  reference: string | { readonly id: string } | null
): string | null {
  return typeof reference === 'string' ? reference : (reference?.id ?? null);
}

async function subscriptionsAt({
  id: provider,
  stripe,
}: HarnessBillingProvider): Promise<readonly ProviderSubscription[]> {
  const { data } = await stripe.subscriptions.list({
    status: 'all',
    limit: 100,
  });
  return data.map((one) => {
    const item = one.items.data[0];
    return {
      provider,
      id: one.id,
      item: item?.id ?? '',
      customer: idOf(one.customer) ?? '',
      account: one.metadata['accountId'] ?? '',
      standing: STANDINGS[one.status] ?? 'ended',
      periodEndMs: (item?.current_period_end ?? 0) * 1000,
      endedAtMs: one.ended_at === null ? null : one.ended_at * 1000,
      endsAtPeriodEnd: one.cancel_at_period_end,
      priceKey: item?.price.lookup_key ?? null,
    };
  });
}

async function chargesAt({
  id: provider,
  stripe,
}: HarnessBillingProvider): Promise<readonly ProviderCharge[]> {
  const { data } = await stripe.charges.list({ limit: 100 });
  return data
    .filter(({ paid, captured }) => paid && captured)
    .map((one) => ({
      id: one.id,
      provider,
      customer: idOf(one.customer) ?? '',
      amount: one.amount_captured,
      refunded: one.amount_refunded,
    }));
}

export async function readProviders(
  nodes: HarnessBillingProviders
): Promise<ProviderRecord> {
  const subscriptions: ProviderSubscription[] = [];
  const charges: ProviderCharge[] = [];
  const customers = new Map<string, string>();
  const credits = new Map<string, number>();
  for (const node of nodes.all()) {
    const { data } = await node.stripe.customers.list({ limit: 100 });
    for (const { id, metadata, balance } of data) {
      customers.set(`${node.id} ${id}`, metadata['accountId'] ?? '');
      credits.set(`${node.id} ${id}`, Math.max(0, -balance));
    }
    if (data.length === 0) continue;
    subscriptions.push(...(await subscriptionsAt(node)));
    charges.push(...(await chargesAt(node)));
  }
  return { subscriptions, charges, customers, credits };
}

export function placeOf(one: {
  readonly provider: string;
  readonly id: string;
}): string {
  return `${one.provider} ${one.id}`;
}

export function isLive({ standing }: ProviderSubscription): boolean {
  return standing !== 'ended' && standing !== 'incomplete';
}
