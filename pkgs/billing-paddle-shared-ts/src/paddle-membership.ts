import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type {
  CallbackResult,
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
import {
  governingMembership,
  isMembershipLive,
} from '@pkgs/billing-root-shared-ts/precedence';
import { matchesOfferPriceHandle } from '@pkgs/billing-root-shared-ts/regional-pricing';

import {
  PADDLE_MEMBERSHIP_CALLBACK_EVENTS,
  PADDLE_PAYMENT_CALLBACK_EVENT,
  PADDLE_SUBSCRIPTION_ENDED_EVENT,
} from './callback-events';
import { membershipStatusOf } from './membership-status';
import type { PaddleFetch } from './paddle-api';
import { PaddleApi, paddleOriginForApiKey } from './paddle-api';
import { PaddleApiError } from './paddle-api-error';
import {
  isPaddleCustomer,
  isPaddleEvent,
  isPaddlePortalSession,
  isPaddlePrice,
  isPaddleRefundTransaction,
  isPaddleSubscription,
  isPaddleTransaction,
  isRefundAdjustment,
} from './paddle-guards';
import { listPaddleMemberships } from './paddle-membership-listing';
import {
  chargesFor,
  checkoutItemFor,
  checkReady,
  checkRefundAmounts,
  PAID_TRANSACTION_STATUSES,
  type PaddlePick,
  paddleChangedAt,
  paddlePriceFields,
  toMembership,
} from './paddle-subscription-fields';
import { readPaddlePayments, requireUniqueRows } from './payment-history';
import { planPaddleRefund } from './refund-plan';
import { verifyPaddleSignature } from './signature';
import type {
  PaddleEvent,
  PaddlePrice,
  PaddleSubscription,
  PaddleTransaction,
} from './wire';
import { PADDLE_CUSTOM_DATA, PADDLE_SIGNATURE_HEADER } from './wire';

export const PADDLE_PROVIDER = 'paddle';

export type PaddleMembershipBillingOptions = {
  readonly apiKey: string;
  readonly webhookSecret: string | null;
  readonly offer: PlusMembershipOffer;
  readonly now: () => number;
  readonly fetch: PaddleFetch;
  readonly origin?: string;
  readonly checkoutUrl?: string | null;
};

function readString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export class PaddleMembershipBilling implements MembershipBilling {
  async cancelMembership(subscriptionId: string): Promise<void> {
    const subscription = await this.current(subscriptionId);
    if (subscription === null || subscription.status === 'canceled') return;
    await this.api.send(
      'POST',
      `/subscriptions/${encodeURIComponent(subscriptionId)}/cancel`,
      { effective_from: 'immediately' }
    );
  }

  readPayments(customerId: string) {
    return readPaddlePayments(this.api, customerId);
  }

  async refundPayment(paymentId: string): Promise<void> {
    const adjustments = await this.api.list(
      `/adjustments?transaction_id=${encodeURIComponent(paymentId)}&per_page=200`,
      isRefundAdjustment
    );
    requireUniqueRows(adjustments);
    if (adjustments.some((entry) => entry.transaction_id !== paymentId))
      throw new Error('paddle: refund adjustment does not match transaction');
    if (
      adjustments.some(
        (adjustment) =>
          adjustment.action === 'refund' &&
          adjustment.status === 'pending_approval'
      )
    )
      return;
    const hasApproved = adjustments.some(
      (entry) => entry.action === 'refund' && entry.status === 'approved'
    );
    const transaction = hasApproved
      ? await this.api.data(
          'GET',
          `/transactions/${encodeURIComponent(paymentId)}`,
          isPaddleRefundTransaction
        )
      : null;
    if (transaction !== null) {
      if (transaction.id !== paymentId)
        throw new Error('paddle: refund transaction identity changed');
      checkRefundAmounts(adjustments, transaction);
    }
    const plan = planPaddleRefund(
      adjustments,
      transaction?.details.line_items ?? []
    );
    if (plan === null) return;
    await this.api.send('POST', '/adjustments', {
      action: 'refund',
      transaction_id: paymentId,
      ...plan,
      reason: 'Membership payment after confirmed account deletion',
    });
  }
  readonly provider = PADDLE_PROVIDER;
  private readonly api: PaddleApi;

  constructor(private readonly options: PaddleMembershipBillingOptions) {
    assert.nonEmptyString(options.apiKey, 'Paddle API key must be non-empty');
    this.api = new PaddleApi({
      apiKey: options.apiKey,
      origin: options.origin ?? paddleOriginForApiKey(options.apiKey),
      fetch: options.fetch,
    });
  }

  private async mintCustomer(input: StartCheckoutInput): Promise<string> {
    if (input.email === null) {
      throw new Error(
        'paddle: a customer needs an email, and the account has none'
      );
    }
    try {
      const customer = await this.api.data(
        'POST',
        '/customers',
        isPaddleCustomer,
        {
          email: input.email,
          custom_data: { [PADDLE_CUSTOM_DATA.accountId]: input.accountId },
        }
      );
      return customer.id;
    } catch (error) {
      if (
        !(error instanceof PaddleApiError) ||
        error.code !== 'customer_already_exists'
      ) {
        throw error;
      }
      const query = new URLSearchParams({ email: input.email });
      const existing = await this.api.list(
        `/customers?${query.toString()}`,
        isPaddleCustomer
      );
      const [customer] = existing;
      if (
        existing.length !== 1 ||
        !customer ||
        customer.email?.toLowerCase() !== input.email.toLowerCase() ||
        customer.custom_data?.[PADDLE_CUSTOM_DATA.accountId] !== input.accountId
      )
        throw new Error(
          'paddle: unable to match an existing customer to the account'
        );
      return customer.id;
    }
  }

  private async priceFor(catalogPriceId: string): Promise<PaddlePrice> {
    const prices = await this.api.list(
      '/prices?status=active&per_page=200',
      isPaddlePrice
    );
    const matches = prices.filter(
      (candidate) =>
        candidate.custom_data?.[PADDLE_CUSTOM_DATA.catalogPriceId] ===
        catalogPriceId
    );
    const [price] = matches;
    if (matches.length !== 1 || price?.status !== 'active') {
      throw new Error(
        `paddle: no active price for lookup key ${catalogPriceId}`
      );
    }
    return price;
  }

  private checkoutLink(transaction: PaddleTransaction): string {
    const hosted = this.options.checkoutUrl ?? null;
    if (hosted === null) {
      const url = readString(transaction.checkout?.url);
      if (!url) throw new Error('paddle: missing checkout URL');
      return url;
    }
    const url = new URL(hosted);
    url.searchParams.set('transaction_id', transaction.id);
    return url.toString();
  }

  private async liveSubscription(
    customerId: string
  ): Promise<PaddleSubscription | null> {
    const query = new URLSearchParams({
      customer_id: customerId,
      status: 'active,trialing,past_due',
      per_page: '200',
    });
    const live = await this.api.list(
      `/subscriptions?${query.toString()}`,
      isPaddleSubscription
    );
    if (live.some((subscription) => subscription.customer_id !== customerId))
      throw new Error('paddle: subscription customer does not match');
    requireUniqueRows(live);
    return governingMembership(
      live.filter((subscription) =>
        isMembershipLive(membershipStatusOf(subscription.status))
      ),
      (subscription) => toMembership(subscription, false)
    );
  }

  private async openCheckout(
    customerId: string,
    pick: PaddlePick
  ): Promise<PaddleTransaction | null> {
    const ready = await this.readyCheckouts(customerId);
    const kept = ready.find((row) => chargesFor(row, pick)) ?? null;
    await this.cancelCheckouts(ready.filter((row) => row !== kept));
    return kept;
  }

  private async cancelCheckouts(
    transactions: readonly PaddleTransaction[]
  ): Promise<void> {
    for (const transaction of transactions) {
      try {
        await this.api.send(
          'PATCH',
          `/transactions/${encodeURIComponent(transaction.id)}`,
          { status: 'canceled' }
        );
      } catch (error) {
        if (
          !(error instanceof PaddleApiError) ||
          ![400, 404, 409, 422].includes(error.status)
        )
          throw error;
      }
    }
  }

  private async readyCheckouts(
    customerId: string
  ): Promise<PaddleTransaction[]> {
    const query = new URLSearchParams({
      customer_id: customerId,
      status: 'ready',
      per_page: '200',
    });
    const ready = await this.api.list(
      `/transactions?${query.toString()}`,
      isPaddleTransaction
    );
    requireUniqueRows(ready);
    for (const row of ready) checkReady(row, customerId);
    return [...ready].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }

  async closeCheckouts(customerId: string): Promise<MembershipChange | null> {
    await this.cancelCheckouts(await this.readyCheckouts(customerId));
    return await this.readLiveMembership(customerId);
  }

  async readLiveMembership(
    customerId: string
  ): Promise<MembershipChange | null> {
    const live = await this.liveSubscription(customerId);
    return live === null ? null : this.changeOf(live, false);
  }

  async startCheckout(input: StartCheckoutInput): Promise<StartCheckoutResult> {
    const customer = input.customerId ?? (await this.mintCustomer(input));
    const change = await this.readLiveMembership(customer);
    if (change !== null) {
      return { kind: 'live_membership', customerId: customer, change };
    }
    const { offer } = this.options;
    const priceKey = input.priceKey ?? offer.defaultPriceKey;
    const spec = offer.prices[priceKey];
    if (spec === undefined) {
      throw new Error(`paddle: no offer price for key ${priceKey}`);
    }
    const pick: PaddlePick = {
      catalogPriceId: spec.catalogPriceId,
      trialEligible: input.trialEligible,
    };
    const open = await this.openCheckout(customer, pick);
    if (open !== null) {
      return {
        kind: 'checkout',
        customerId: customer,
        url: this.checkoutLink(open),
      };
    }
    const paidMeanwhile = await this.readLiveMembership(customer);
    if (paidMeanwhile !== null) {
      return {
        kind: 'live_membership',
        customerId: customer,
        change: paidMeanwhile,
      };
    }
    const price = await this.priceFor(spec.catalogPriceId);
    const transaction = await this.api.data(
      'POST',
      '/transactions',
      isPaddleTransaction,
      {
        items: [checkoutItemFor(price, input.trialEligible)],
        customer_id: customer,
        collection_mode: 'automatic',
        custom_data: { [PADDLE_CUSTOM_DATA.accountId]: input.accountId },
      }
    );
    checkReady(transaction, customer);
    const kept = (await this.openCheckout(customer, pick)) ?? transaction;
    return {
      kind: 'checkout',
      customerId: customer,
      url: this.checkoutLink(kept),
    };
  }

  async openPortal(input: OpenPortalInput): Promise<{ readonly url: string }> {
    const session = await this.api.data(
      'POST',
      `/customers/${encodeURIComponent(input.customerId)}/portal-sessions`,
      isPaddlePortalSession,
      {}
    );
    return { url: session.urls.general.overview };
  }

  private verified(input: ReadCallbackInput): PaddleEvent | null {
    const secret = this.options.webhookSecret;
    const header = input.headers.get(PADDLE_SIGNATURE_HEADER);
    if (secret === null || header === null) return null;
    const ok = verifyPaddleSignature({
      secret,
      payload: input.rawBody,
      header,
      nowMs: this.options.now(),
    });
    if (!ok) return null;
    const event = parseJson(input.rawBody);
    return isPaddleEvent(event) ? event : null;
  }

  private offerPriceKey(subscription: PaddleSubscription): string | null {
    const catalogPriceId = readString(
      subscription.items[0]?.price.custom_data?.[
        PADDLE_CUSTOM_DATA.catalogPriceId
      ]
    );
    if (catalogPriceId === null) return null;
    const match = Object.values(this.options.offer.prices).find((spec) =>
      matchesOfferPriceHandle(spec, catalogPriceId)
    );
    return match?.key ?? null;
  }

  private async current(id: string): Promise<PaddleSubscription | null> {
    try {
      const subscription = await this.api.data(
        'GET',
        `/subscriptions/${encodeURIComponent(id)}`,
        isPaddleSubscription
      );
      if (subscription.id !== id)
        throw new Error('paddle: subscription identity changed');
      return subscription;
    } catch (error) {
      if (error instanceof PaddleApiError && error.status === 404) return null;
      throw error;
    }
  }

  private paymentCallback(event: PaddleEvent): CallbackResult {
    const customerId = readString(event.data['customer_id']);
    const paidAtMs = Date.parse(event.occurred_at);
    return customerId === null ||
      readString(event.data.id) === null ||
      !Number.isFinite(paidAtMs)
      ? { kind: 'ignored' }
      : {
          kind: 'payments',
          provider: this.provider,
          customerId,
          paidAtMs,
        };
  }
  async readCallback(input: ReadCallbackInput): Promise<CallbackResult> {
    const event = this.verified(input);
    if (event === null) return { kind: 'unverified' };
    if (event.event_type === PADDLE_PAYMENT_CALLBACK_EVENT)
      return this.paymentCallback(event);
    if (PADDLE_MEMBERSHIP_CALLBACK_EVENTS[event.event_type] !== true) {
      return { kind: 'ignored' };
    }
    const id = readString(event.data.id);
    if (id === null) return { kind: 'ignored' };
    const subscription = await this.current(id);
    if (subscription === null) return { kind: 'ignored' };
    const reported = event.data['customer_id'];
    if (reported !== undefined && reported !== subscription.customer_id)
      throw new Error('paddle: callback customer does not match subscription');
    const change = this.changeOf(
      subscription,
      event.event_type === PADDLE_SUBSCRIPTION_ENDED_EVENT
    );
    return change === null
      ? { kind: 'ignored' }
      : { kind: 'membership', ...change };
  }

  async readMembership(subscriptionId: string) {
    const subscription = await this.current(subscriptionId);
    return subscription === null ? null : this.changeOf(subscription, false);
  }

  listMemberships(request: MembershipListRequest): Promise<MembershipListPage> {
    return listPaddleMemberships(this.api, request);
  }

  private async readTransaction(
    transactionId: string
  ): Promise<PaddleTransaction | null> {
    try {
      const transaction = await this.api.data(
        'GET',
        `/transactions/${encodeURIComponent(transactionId)}`,
        isPaddleTransaction
      );
      if (transaction.id !== transactionId) {
        throw new Error('paddle: transaction identity changed');
      }
      return transaction;
    } catch (error) {
      if (error instanceof PaddleApiError && error.status === 404) return null;
      throw error;
    }
  }

  async readPaidCheckout(transactionId: string): Promise<PaidCheckout | null> {
    const transaction = await this.readTransaction(transactionId);
    if (
      transaction === null ||
      !PAID_TRANSACTION_STATUSES.has(transaction.status)
    ) {
      return null;
    }
    const subscriptionId = readString(transaction.subscription_id);
    if (subscriptionId === null) return null;
    const change = await this.readMembership(subscriptionId);
    if (change === null || !isMembershipLive(change.membership.status)) {
      return null;
    }
    if (change.customerId !== transaction.customer_id) {
      throw new Error(
        'paddle: transaction customer does not match subscription'
      );
    }
    return {
      accountId: readString(
        transaction.custom_data?.[PADDLE_CUSTOM_DATA.accountId]
      ),
      change,
    };
  }

  private changeOf(
    subscription: PaddleSubscription,
    ended: boolean
  ): MembershipChange | null {
    const customerId = readString(subscription.customer_id);
    if (customerId === null) return null;
    return {
      provider: this.provider,
      customerId,
      subscriptionId: subscription.id,
      offerPriceKey: this.offerPriceKey(subscription),
      membership: toMembership(subscription, ended),
      ...paddlePriceFields(subscription),
      ...paddleChangedAt(subscription),
    };
  }
}
