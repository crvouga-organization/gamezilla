import { Handles } from '@product/test-ids-shared/handles';
import { actorUi, pollUntil } from '@product/test-world-harness/actor-ui';
import {
  type ProductHarness,
  productExtra,
} from '@product/test-world-harness/harness';
import {
  partitioned,
  serverIds,
} from '@product/test-world-harness/observations';
import { billingProviders } from './billing-provider-driver';
import { billingButtonEnabled } from './billing-reads';

export const BILLING_WAIT_MS = 20_000;

export const STRIPE_PAGE = {
  checkout: 'stripe-mock-checkout',
  checkoutCard: 'stripe-mock-card',
  checkoutExpiry: 'stripe-mock-exp',
  checkoutCvc: 'stripe-mock-cvc',
  checkoutZip: 'stripe-mock-zip',
  checkoutPay: 'stripe-mock-pay',
  checkoutCancel: 'stripe-mock-cancel',
  portalReturn: 'stripe-mock-portal-return',
  portalNotice: 'stripe-mock-portal-notice',
  portalCancelSubscription: 'stripe-mock-portal-cancel-plan',
  portalCancelReason: (reason: string) => `stripe-mock-portal-reason-${reason}`,
  portalCancelConfirm: 'stripe-mock-portal-cancel-confirm',
  portalRenew: 'stripe-mock-portal-renew',
  portalChangeInterval: 'stripe-mock-portal-update-plan',
  portalPriceOption: (lookupKey: string) =>
    `stripe-mock-portal-price-option-${lookupKey}`,
  portalContinue: 'stripe-mock-portal-continue',
  portalConfirmUpdate: 'stripe-mock-portal-confirm-update',
  portalAddPaymentMethod: 'stripe-mock-portal-add-payment-method',
  portalCard: 'stripe-mock-portal-card',
  portalExpiry: 'stripe-mock-portal-exp',
  portalCvc: 'stripe-mock-portal-cvc',
  portalZip: 'stripe-mock-portal-zip',
  portalSaveCard: 'stripe-mock-portal-save-card',
  portalPayInvoice: 'stripe-mock-portal-pay-invoice',
} as const;

export const TEST_CARD = {
  number: '4242424242424242',
  expiry: '12 / 34',
  cvc: '123',
  zip: '94107',
} as const;

async function waitForBillingOrigin(
  s: ProductHarness,
  actorId: string,
  origin: string
) {
  const browser = s.actors.get(actorId)?.browser;
  await browser?.waitForNavigation(
    (href) => URL.canParse(href) && new URL(href).origin === origin,
    BILLING_WAIT_MS
  );
}

export async function backOnBilling(s: ProductHarness, actorId: string) {
  const host = productExtra(s).ui;
  if (host.kind === 'bun-webview')
    await waitForBillingOrigin(s, actorId, host.webOrigin);
  const ui = await actorUi(s, actorId);
  await ui
    .get(STRIPE_PAGE.checkout)
    .expect.hidden({ timeoutMs: BILLING_WAIT_MS });
  await ui
    .get(Handles.billingScreen)
    .expect.visible({ timeoutMs: BILLING_WAIT_MS });
}

type WaitOptions = { readonly timeoutMs: number };

type PersonNode = {
  readonly isVisible: () => Promise<boolean>;
  readonly tap: (options: WaitOptions) => Promise<unknown>;
  readonly expect: {
    readonly hidden: (options: WaitOptions) => Promise<unknown>;
  };
};

export type PersonUi = { readonly get: (testId: string) => PersonNode };

export async function dismissOfferWelcomeOn(ui: PersonUi): Promise<void> {
  const welcome = ui.get(Handles.billingOfferWelcome);
  if (!(await welcome.isVisible())) return;
  await ui
    .get(Handles.billingOfferWelcomeContinue)
    .tap({ timeoutMs: BILLING_WAIT_MS });
  await welcome.expect.hidden({ timeoutMs: BILLING_WAIT_MS });
}

export async function dismissOfferWelcome(
  s: ProductHarness,
  actorId: string
): Promise<void> {
  await dismissOfferWelcomeOn(await actorUi(s, actorId));
}

export async function pressBillingButton(
  s: ProductHarness,
  actorId: string,
  which: 'subscribe' | 'manage'
): Promise<void> {
  await pollUntil(
    s,
    async () => ((await billingButtonEnabled(s, actorId, which)) ? true : null),
    {
      maxMs: BILLING_WAIT_MS,
      description: `the billing ${which} button to accept a press`,
    }
  );
  await dismissOfferWelcome(s, actorId);
  const ui = await actorUi(s, actorId);
  await ui
    .get(
      which === 'subscribe' ? Handles.billingSubscribe : Handles.billingManage
    )
    .tap({ timeoutMs: BILLING_WAIT_MS });
  const http = productExtra(s).http;
  if (http.kind === 'stack')
    await waitForBillingOrigin(s, actorId, http.billingOrigin);
}

function holdConfirmationLookups(s: ProductHarness): void {
  const cut = new Set(partitioned(s));
  for (const provider of billingProviders(s).all()) {
    if (!cut.has(`${provider.netNode}|${s.harness.loadBalancer.id}`)) continue;
    for (const server of serverIds(s)) {
      s.session.network.partition(server, provider.netNode);
      s.harness.partition(server, provider.netNode);
    }
  }
}

export function releaseConfirmationLookups(s: ProductHarness): void {
  for (const provider of billingProviders(s).all()) {
    for (const server of serverIds(s)) {
      s.session.network.heal(server, provider.netNode);
      s.harness.heal(server, provider.netNode);
    }
  }
}

export async function enterTestPaymentMethod(
  ui: Awaited<ReturnType<typeof actorUi>>
): Promise<void> {
  const fields = [
    [STRIPE_PAGE.checkoutCard, TEST_CARD.number],
    [STRIPE_PAGE.checkoutExpiry, TEST_CARD.expiry],
    [STRIPE_PAGE.checkoutCvc, TEST_CARD.cvc],
    [STRIPE_PAGE.checkoutZip, TEST_CARD.zip],
  ] as const;
  for (const [name, value] of fields) {
    const field = ui.get(name);
    await field.wait('enabled', { timeoutMs: BILLING_WAIT_MS });
    if ((await field.attribute('readonly')) !== null)
      throw new Error(`${name} is read only`);
    await field.input(value, { timeoutMs: BILLING_WAIT_MS });
  }
  await ui
    .get(STRIPE_PAGE.checkoutPay)
    .wait('enabled', { timeoutMs: BILLING_WAIT_MS });
}

export async function payOnCheckoutPage(
  s: ProductHarness,
  actorId: string
): Promise<void> {
  const ui = await actorUi(s, actorId);
  await enterTestPaymentMethod(ui);
  holdConfirmationLookups(s);
  await ui.get(STRIPE_PAGE.checkoutPay).tap({ timeoutMs: BILLING_WAIT_MS });
}
