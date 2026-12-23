import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { changedAt } from '@pkgs/billing-root-shared-ts/changed-at';
import type {
  CallbackResult,
  Membership,
  MembershipBilling,
  MembershipChange,
  MembershipListPage,
  MembershipListRequest,
  OpenPortalInput,
  PaidCheckout,
  ReadCallbackInput,
  StartCheckoutInput,
  StartCheckoutResult,
} from '@pkgs/billing-root-shared-ts/membership';
import type { PlusMembershipOffer } from '@pkgs/billing-root-shared-ts/offer';
import { isMembershipLive } from '@pkgs/billing-root-shared-ts/precedence';
import { STRIPE_MEMBERSHIP_CALLBACK_EVENTS } from '@pkgs/billing-stripe-shared-ts/callback-events';
import {
  STRIPE_PORTAL_CONFIGURATION_ID,
  STRIPE_PORTAL_CONFIGURATION_METADATA_KEY,
} from '@pkgs/billing-stripe-shared-ts/offer-reconcile';
import Stripe from 'stripe';
import {
  expireStripeCheckouts,
  liveStripeSubscription,
} from './stripe-checkout-reuse';
import { listStripeMemberships } from './stripe-membership-listing';
import { startStripeCheckout } from './stripe-start-checkout';
import type { UnknownRecord } from './stripe-subscription-fields';
import {
  asRecord,
  creditCentsFromCustomer,
  readId,
  readNumber,
  readOfferPriceKey,
  readPriceFields,
  readString,
  stripeChangedAt,
  toCurrentMembership,
  toEndedMembership,
} from './stripe-subscription-fields';

export const STRIPE_PROVIDER = 'stripe';

function claimedEventId(rawBody: string): string | null {
  try {
    const id = readString(asRecord(JSON.parse(rawBody)) ?? {}, 'id');
    return id !== null && /^evt_\w+$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

function isMissing(error: unknown): boolean {
  return (
    error instanceof Stripe.errors.StripeInvalidRequestError &&
    error.statusCode === 404
  );
}

function subscriptionIdFromInvoice(invoice: UnknownRecord): string | null {
  const parent = asRecord(invoice['parent']);
  const subDetails =
    parent === null ? null : asRecord(parent['subscription_details']);
  const fromParent =
    subDetails === null ? null : readId(subDetails, 'subscription');
  return fromParent ?? readId(invoice, 'subscription');
}

function disputeTimestampMs(
  dispute: UnknownRecord | null,
  event: Stripe.Event,
  nowMs: number
): number {
  const fromDispute = dispute === null ? null : readNumber(dispute, 'created');
  if (fromDispute !== null) return fromDispute * 1000;
  if (typeof event.created === 'number' && Number.isFinite(event.created)) {
    return event.created * 1000;
  }
  return nowMs;
}

function disputePatch(
  event: Stripe.Event,
  nowMs: number
): Pick<MembershipChange, 'disputedAtMs'> {
  if (
    event.type !== 'charge.dispute.created' &&
    event.type !== 'charge.dispute.closed'
  ) {
    return {};
  }
  const dispute = asRecord(event.data.object);
  const disputedMs = disputeTimestampMs(dispute, event, nowMs);
  if (event.type === 'charge.dispute.created') {
    return { disputedAtMs: disputedMs };
  }
  const status = dispute === null ? null : readString(dispute, 'status');
  return { disputedAtMs: status === 'lost' ? disputedMs : null };
}

export type StripeMembershipTransport = {
  readonly origin?: string;
  readonly maxNetworkRetries?: number;
  readonly fetch?: (
    input: RequestInfo | URL,
    init?: RequestInit
  ) => Promise<Response>;
};

export class StripeMembershipBilling implements MembershipBilling {
  async cancelMembership(subscriptionId: string): Promise<void> {
    const subscription = await this.current(subscriptionId);
    if (
      subscription === null ||
      readString(subscription, 'status') === 'canceled'
    )
      return;
    await this.stripe.subscriptions.cancel(subscriptionId, {
      invoice_now: false,
      prorate: false,
    });
  }

  async readPayments(customerId: string) {
    const payments = [];
    for await (const charge of this.stripe.charges.list({
      customer: customerId,
      limit: 100,
    })) {
      if (!charge.paid || !charge.captured) continue;
      payments.push({
        id: charge.id,
        paidAtMs: charge.created * 1_000,
        amountMinor: charge.amount_captured,
        currency: charge.currency,
        refundedMinor: charge.amount_refunded,
      });
    }
    return payments;
  }

  async refundPayment(paymentId: string): Promise<void> {
    const charge = await this.stripe.charges.retrieve(paymentId);
    if (charge.amount_refunded >= charge.amount_captured) return;
    await this.stripe.refunds.create(
      {
        charge: paymentId,
        amount: charge.amount_captured - charge.amount_refunded,
      },
      { idempotencyKey: `account-deletion:${paymentId}` }
    );
  }
  private readonly stripe: Stripe;
  private readonly offer: PlusMembershipOffer;
  private readonly webhookSecret: string | null;
  private readonly now: () => number;
  readonly provider: string;

  constructor(options: {
    readonly stripe: Stripe;
    readonly offer: PlusMembershipOffer;
    readonly webhookSecret: string | null;
    readonly now: () => number;
    readonly provider?: string;
  }) {
    assert.defined(options.stripe, 'Stripe client must be provided');
    assert.ok(
      typeof options.now === 'function',
      'Stripe membership clock must be a function'
    );
    this.stripe = options.stripe;
    this.offer = options.offer;
    this.webhookSecret = options.webhookSecret;
    this.now = options.now;
    this.provider = options.provider ?? STRIPE_PROVIDER;
  }

  startCheckout(input: StartCheckoutInput): Promise<StartCheckoutResult> {
    return new Promise<StartCheckoutResult>((resolve) => {
      resolve(
        startStripeCheckout({
          stripe: this.stripe,
          offer: this.offer,
          input,
          nowMs: this.now(),
          changeOf: (subscription) => this.changeOf(subscription, false),
        })
      );
    });
  }

  async closeCheckouts(customerId: string): Promise<MembershipChange | null> {
    await expireStripeCheckouts(this.stripe, customerId);
    return await this.readLiveMembership(customerId);
  }

  async readLiveMembership(
    customerId: string
  ): Promise<MembershipChange | null> {
    const live = await liveStripeSubscription(this.stripe, customerId);
    return live === null ? null : await this.changeOf(live, false);
  }

  async openPortal(input: OpenPortalInput): Promise<{ readonly url: string }> {
    const configuration = await this.portalConfiguration();
    const portal = await this.stripe.billingPortal.sessions.create({
      customer: input.customerId,
      return_url: input.returnUrl,
      ...(configuration === null ? {} : { configuration }),
    });
    return { url: portal.url };
  }

  private portalConfigurationId: string | null = null;

  private async portalConfiguration(): Promise<string | null> {
    assert.defined(
      this.stripe,
      'Stripe client must be initialized before reading portal configuration'
    );
    if (this.portalConfigurationId !== null) return this.portalConfigurationId;
    const listed = await this.stripe.billingPortal.configurations.list({
      active: true,
      limit: 100,
    });
    const ours = listed.data.find(
      (configuration) =>
        configuration.metadata?.[STRIPE_PORTAL_CONFIGURATION_METADATA_KEY] ===
        STRIPE_PORTAL_CONFIGURATION_ID
    );
    this.portalConfigurationId = ours?.id ?? null;
    return this.portalConfigurationId;
  }

  private async current(id: string): Promise<UnknownRecord | null> {
    try {
      return asRecord(await this.stripe.subscriptions.retrieve(id));
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
  }

  private async invoiceRefunded(invoiceId: string): Promise<boolean> {
    const payments = await this.stripe.invoicePayments.list({
      invoice: invoiceId,
      limit: 10,
    });
    const paid = payments.data.filter(
      (payment) =>
        payment.status === 'paid' &&
        payment.amount_paid !== null &&
        payment.amount_paid > 0 &&
        payment.payment.type === 'payment_intent'
    );
    if (paid.length === 0) return false;
    for (const payment of paid) {
      const intent = payment.payment.payment_intent;
      const intentId = typeof intent === 'string' ? intent : intent?.id;
      if (intentId === undefined) return false;
      const charge = asRecord(
        (
          await this.stripe.paymentIntents.retrieve(intentId, {
            expand: ['latest_charge'],
          })
        ).latest_charge
      );
      const amount = readNumber(charge, 'amount');
      const refundedAmount = readNumber(charge, 'amount_refunded');
      if (amount === null || refundedAmount === null) return false;
      if (refundedAmount < amount) return false;
    }
    return true;
  }

  private async subscriptionPaidBy(
    charge: UnknownRecord
  ): Promise<string | null> {
    const intentId = readId(charge, 'payment_intent');
    if (intentId === null) return null;
    const payments = await this.stripe.invoicePayments.list({
      payment: { type: 'payment_intent', payment_intent: intentId },
      limit: 1,
    });
    const invoiceId = payments.data[0]?.invoice;
    const id = typeof invoiceId === 'string' ? invoiceId : invoiceId?.id;
    if (id === undefined) return null;
    const invoice = await this.stripe.invoices.retrieve(id);
    const subscription = invoice.parent?.subscription_details?.subscription;
    if (subscription === undefined) return null;
    return typeof subscription === 'string' ? subscription : subscription.id;
  }

  private async subscriptionIdFromDispute(
    dispute: UnknownRecord
  ): Promise<string | null> {
    const direct = await this.subscriptionPaidBy(dispute);
    if (direct !== null) return direct;
    const expandedCharge = asRecord(dispute['charge']);
    if (expandedCharge !== null) {
      return await this.subscriptionPaidBy(expandedCharge);
    }
    const chargeId = readString(dispute, 'charge');
    if (chargeId === null) return null;
    try {
      const charge = asRecord(await this.stripe.charges.retrieve(chargeId));
      return charge === null ? null : await this.subscriptionPaidBy(charge);
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
  }

  private async subscriptionIdOf(event: Stripe.Event): Promise<string | null> {
    const object = asRecord(event.data.object);
    if (object === null) return null;
    if (event.type === 'charge.refunded') {
      return await this.subscriptionPaidBy(object);
    }
    if (event.type === 'invoice.payment_failed') {
      return subscriptionIdFromInvoice(object);
    }
    if (
      event.type === 'charge.dispute.created' ||
      event.type === 'charge.dispute.closed'
    ) {
      return await this.subscriptionIdFromDispute(object);
    }
    return readString(object, 'id');
  }

  private paymentCallback(event: Stripe.Event): CallbackResult {
    const charge = asRecord(event.data.object);
    const customerId = charge === null ? null : readId(charge, 'customer');
    if (customerId === null) return { kind: 'ignored' };
    return {
      kind: 'payments',
      provider: this.provider,
      customerId,
      paidAtMs: event.created * 1000,
    };
  }

  private async eventOnRecord(rawBody: string): Promise<Stripe.Event | null> {
    const id = claimedEventId(rawBody);
    if (id === null) return null;
    try {
      return await this.stripe.events.retrieve(id);
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
  }

  private async authenticEvent(
    rawBody: string,
    signature: string
  ): Promise<Stripe.Event | null> {
    if (this.webhookSecret === null) return await this.eventOnRecord(rawBody);
    try {
      return await this.stripe.webhooks.constructEventAsync(
        rawBody,
        signature,
        this.webhookSecret,
        undefined,
        undefined,
        this.now()
      );
    } catch {
      return null;
    }
  }

  async readCallback(input: ReadCallbackInput): Promise<CallbackResult> {
    const signature = input.headers.get('stripe-signature');
    if (signature === null) return { kind: 'unverified' };
    const event = await this.authenticEvent(input.rawBody, signature);
    if (event === null) return { kind: 'unverified' };

    if (STRIPE_MEMBERSHIP_CALLBACK_EVENTS[event.type] !== true) {
      return { kind: 'ignored' };
    }
    if (event.type === 'charge.succeeded') {
      return this.paymentCallback(event);
    }
    const id = await this.subscriptionIdOf(event);
    if (id === null) return { kind: 'ignored' };
    const subscription = await this.current(id);
    if (subscription === null) return { kind: 'ignored' };
    const change = await this.changeOf(
      subscription,
      event.type === 'customer.subscription.deleted'
    );
    return change === null
      ? { kind: 'ignored' }
      : {
          kind: 'membership',
          ...change,
          ...disputePatch(event, this.now()),
          ...changedAt([event.created * 1000]),
        };
  }

  async readMembership(subscriptionId: string) {
    const subscription = await this.current(subscriptionId);
    return subscription === null
      ? null
      : await this.changeOf(subscription, false);
  }

  listMemberships(request: MembershipListRequest): Promise<MembershipListPage> {
    return listStripeMemberships(this.stripe, request);
  }

  async readPaidCheckout(sessionId: string): Promise<PaidCheckout | null> {
    let session: Stripe.Checkout.Session;
    try {
      session = await this.stripe.checkout.sessions.retrieve(sessionId, {
        expand: ['subscription'],
      });
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
    if (session.status !== 'complete' || session.mode !== 'subscription') {
      return null;
    }
    const subscription = asRecord(session.subscription);
    if (subscription === null) return null;
    const change = await this.changeOf(subscription, false);
    if (change === null) return null;
    if (!isMembershipLive(change.membership.status)) return null;
    return {
      accountId: session.client_reference_id,
      change,
    };
  }

  private async changeOf(
    subscription: UnknownRecord,
    deleted: boolean
  ): Promise<MembershipChange | null> {
    const subscriptionId = readString(subscription, 'id');
    const customerId = readId(subscription, 'customer');
    if (subscriptionId === null || customerId === null) return null;
    const creditCents = await this.creditCentsOf(customerId);
    return {
      provider: this.provider,
      customerId,
      subscriptionId,
      offerPriceKey: readOfferPriceKey(subscription, this.offer),
      membership: await this.membershipOf(subscription, deleted),
      ...readPriceFields(subscription),
      ...stripeChangedAt(subscription),
      ...(creditCents === undefined ? {} : { creditCents }),
    };
  }

  private async creditCentsOf(customerId: string): Promise<number | undefined> {
    try {
      return creditCentsFromCustomer(
        asRecord(await this.stripe.customers.retrieve(customerId))
      );
    } catch (error) {
      if (
        error instanceof Stripe.errors.StripeInvalidRequestError &&
        error.statusCode === 404
      ) {
        return undefined;
      }
      throw error;
    }
  }

  private async membershipOf(
    subscription: UnknownRecord,
    deleted: boolean
  ): Promise<Membership> {
    const membership = deleted
      ? toEndedMembership(subscription)
      : toCurrentMembership(subscription);
    if (membership.status !== 'ended') return membership;
    const latestInvoice = readId(subscription, 'latest_invoice');
    if (latestInvoice === null) return membership;
    if (!(await this.invoiceRefunded(latestInvoice))) return membership;
    return { status: 'ended', periodEndMs: null, endsAtPeriodEnd: false };
  }
}

function stripeClientConfig(
  transport: StripeMembershipTransport | undefined
): Pick<Stripe.StripeConfig, 'host' | 'port' | 'protocol'> {
  if (transport?.origin === undefined) return {};
  const url = new URL(transport.origin);
  const port =
    url.port === '' ? (url.protocol === 'https:' ? 443 : 80) : Number(url.port);
  return {
    host: url.hostname,
    port,
    protocol: url.protocol === 'https:' ? 'https' : 'http',
  };
}

export function createStripeClient(
  secretKey: string,
  transport?: StripeMembershipTransport
): Stripe {
  return new Stripe(secretKey, {
    httpClient: Stripe.createFetchHttpClient(transport?.fetch),
    ...stripeClientConfig(transport),
    ...(transport?.maxNetworkRetries === undefined
      ? {}
      : { maxNetworkRetries: transport.maxNetworkRetries }),
  });
}

export function createStripeMembershipBilling(args: {
  readonly secretKey: string;
  readonly webhookSecret: string | null;
  readonly offer: PlusMembershipOffer;
  readonly now: () => number;
  readonly transport?: StripeMembershipTransport;
  readonly provider?: string;
}): StripeMembershipBilling {
  return new StripeMembershipBilling({
    stripe: createStripeClient(args.secretKey, args.transport),
    offer: args.offer,
    webhookSecret: args.webhookSecret,
    now: args.now,
    ...(args.provider === undefined ? {} : { provider: args.provider }),
  });
}
