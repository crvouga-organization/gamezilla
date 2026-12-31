import { defineAction } from '@platform/test-runtime-shared/define-action';
import { subscribeToOffer } from '@product/billing-harness/billing-actions';
import {
  BILLING_OBSERVE_KINDS,
  driveProvider,
} from '@product/billing-harness/billing-provider-driver';
import { checkoutAtProvider } from '@product/billing-harness/provider-scenarios';
import {
  customerOf,
  providerSubscriptions,
  subscriptionProviderOf,
  subscriptionStripe,
} from '@product/billing-harness/subscriber-accounts';
import { partition, restoreNetwork } from '@product/test-world-harness/actions';
import {
  type ProductHarness,
  productExtra,
} from '@product/test-world-harness/harness';
import { accountIdOf } from '@product/test-world-harness/identity';
import { partitioned } from '@product/test-world-harness/observations';

export const BILLING_PAYER = 'alice';
export const BILLING_SECOND_DEVICE = 'alice-phone';

const SETTLE_STEP_MS = 5000;
const SETTLE_STEPS = 3;

const BILLING_STIMULI = [
  'subscribe',
  ...BILLING_OBSERVE_KINDS,
  'resubscribe',
  'second_device_offline',
  'second_device_online',
] as const;

export type BillingStimulus = (typeof BILLING_STIMULI)[number];

const LIVE = new Set(['trialing', 'active']);
const ENDED = new Set(['canceled', 'unpaid', 'incomplete_expired']);

type ProviderView = {
  readonly status: string | null;
  readonly cancelAtPeriodEnd: boolean;
};

async function providerView(s: ProductHarness): Promise<ProviderView> {
  const none = { status: null, cancelAtPeriodEnd: false };
  const accountId = await accountIdOf(s, BILLING_PAYER);
  if (accountId === null) return none;
  const provider = await subscriptionProviderOf(s, accountId);
  let customer: string;
  try {
    customer = await customerOf(s, accountId, provider);
  } catch {
    return none;
  }
  const latest = (
    await providerSubscriptions(customer, subscriptionStripe(s, provider))
  )[0];
  return {
    status: latest?.status ?? null,
    cancelAtPeriodEnd: latest?.cancel_at_period_end ?? false,
  };
}

export function billingDeviceOffline(
  s: ProductHarness,
  actor: string
): Promise<boolean> {
  const handle = s.actors.get(actor);
  if (handle !== undefined) return Promise.resolve(handle.network.isOffline());
  return Promise.resolve(
    partitioned(s).some((pair) => pair.split('|').includes(actor))
  );
}

function subscriptionStimulus(view: ProviderView): BillingStimulus {
  return view.status === null ? 'subscribe' : 'redeliver_last_event';
}

function liveStimuli(view: ProviderView): readonly BillingStimulus[] {
  if (view.status === null || !LIVE.has(view.status)) return [];
  return [
    'period_end',
    'payment_failed',
    'cancel_now',
    'switch_interval',
    view.cancelAtPeriodEnd ? 'resume' : 'cancel_at_period_end',
  ];
}

function pastDueStimuli(view: ProviderView): readonly BillingStimulus[] {
  if (view.status !== 'past_due') return [];
  return ['payment_recovered', 'payment_retries_exhausted', 'cancel_now'];
}

function endedStimuli(view: ProviderView): readonly BillingStimulus[] {
  return view.status !== null && ENDED.has(view.status) ? ['resubscribe'] : [];
}

async function deviceStimuli(
  s: ProductHarness
): Promise<readonly BillingStimulus[]> {
  const hasDeviceSeam =
    s.session.caps.has('partition') ||
    productExtra(s).ui.kind === 'bun-webview';
  if (!hasDeviceSeam) return [];
  return [
    (await billingDeviceOffline(s, BILLING_SECOND_DEVICE))
      ? 'second_device_online'
      : 'second_device_offline',
  ];
}

export async function legalStimuli(
  s: ProductHarness
): Promise<readonly BillingStimulus[]> {
  const view = await providerView(s);
  return [
    subscriptionStimulus(view),
    ...liveStimuli(view),
    ...pastDueStimuli(view),
    ...endedStimuli(view),
    ...(await deviceStimuli(s)),
  ];
}

async function settleBilling(s: ProductHarness): Promise<void> {
  await providerView(s);
  for (let i = 0; i < SETTLE_STEPS; i += 1) {
    await s.session.advanceTime(SETTLE_STEP_MS);
    await s.session.waitForIdle();
  }
}

async function stimulate(
  s: ProductHarness,
  stimulus: BillingStimulus
): Promise<void> {
  const accountId = await accountIdOf(s, BILLING_PAYER);
  if (accountId === null)
    throw new Error('billing lifecycle: the payer is signed out');
  if (stimulus === 'subscribe') {
    await Promise.resolve(subscribeToOffer.act(s, BILLING_PAYER));
  } else if (stimulus === 'resubscribe') {
    await Promise.resolve(checkoutAtProvider.act(s, BILLING_PAYER));
  } else if (stimulus === 'second_device_offline') {
    await Promise.resolve(partition.act(s, BILLING_SECOND_DEVICE));
  } else if (stimulus === 'second_device_online') {
    await Promise.resolve(restoreNetwork.act(s));
  } else {
    await driveProvider(s, accountId, stimulus);
    await s.session.waitForIdle();
  }
  await settleBilling(s);
}

export const billingStimulus = defineAction({
  name: 'billingStimulus',
  pool: false,
  act: async (s: ProductHarness, stimulus: BillingStimulus) => {
    const legal = await legalStimuli(s);
    if (!legal.includes(stimulus)) {
      throw new Error(
        `billing lifecycle: "${stimulus}" is not possible now (possible: ${legal.join(', ')})`
      );
    }
    await stimulate(s, stimulus);
  },
});
