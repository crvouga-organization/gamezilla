import { assert } from '@platform/assert-shared/singleton';
import type { SubscriptionOffer } from '@platform/payments-shared/offer';
import {
  governingSubscription,
  isSubscriptionLive,
} from '@platform/payments-shared/precedence';
import { matchesOfferPriceHandle } from '@platform/payments-shared/regional-pricing';
import type {
  CallbackResult,
  OpenPortalInput,
  PaidCheckout,
  ReadCallbackInput,
  StartCheckoutInput,
  StartCheckoutResult,
  SubscriptionBilling,
  SubscriptionChange,
  SubscriptionListPage,
  SubscriptionListRequest,
} from '@platform/payments-shared/subscription';

import {
  PADDLE_PAYMENT_CALLBACK_EVENT,
  PADDLE_SUBSCRIPTION_CALLBACK_EVENTS,
  PADDLE_SUBSCRIPTION_ENDED_EVENT,
} from './callback-events';
import {
  PaddleApi,
  type PaddleFetch,
  paddleOriginForApiKey,
} from './paddle-api';
import { PaddleApiError } from './paddle-api-error';
import {
  chargesFor,
  checkoutItemFor,
  checkReady,
  isPaddleCheckout,
  type PaddleCheckout,
  type PaddlePick,
} from './paddle-checkout';
import {
  isPaddleCustomer,
  isPaddleEvent,
  isPaddlePortalSession,
  isPaddlePrice,
  isPaddleSubscription,
  isPaddleTransaction,
} from './paddle-guards';
import {
  PAID_TRANSACTION_STATUSES,
  paddleChangedAt,
  paddlePriceFields,
  toSubscription,
} from './paddle-subscription-fields';
import { listPaddleSubscriptions } from './paddle-subscription-listing';
import {
  readPaddlePayments,
  refundPaddlePayment,
  requireUniqueRows,
} from './payment-history';
import { verifyPaddleSignature } from './signature';
import { subscriptionStatusOf } from './subscription-status';
import type { Guard } from './value-guards';
import {
  PADDLE_CUSTOM_DATA,
  PADDLE_PROVIDER,
  PADDLE_SIGNATURE_HEADER,
  type PaddleEvent,
  type PaddlePrice,
  type PaddleSubscription,
  type PaddleTransaction,
} from './wire';

export type PaddleSubscriptionBillingOptions = {
  readonly apiKey: string;
  readonly webhookSecret: string | null;
  readonly offer: SubscriptionOffer;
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

export class PaddleSubscriptionBilling implements SubscriptionBilling {
  async cancelSubscription(subscriptionId: string): Promise<void> {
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

  refundPayment(paymentId: string): Promise<void> {
    return refundPaddlePayment(this.api, paymentId);
  }
  readonly provider = PADDLE_PROVIDER;
  private readonly api: PaddleApi;

  constructor(private readonly options: PaddleSubscriptionBillingOptions) {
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

  private checkoutLink(transaction: PaddleCheckout): string {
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
    return governingSubscription(
      live.filter((subscription) =>
        isSubscriptionLive(subscriptionStatusOf(subscription.status))
      ),
      toSubscription
    );
  }

  private async openCheckout(
    customerId: string,
    pick: PaddlePick
  ): Promise<PaddleCheckout | null> {
    const ready = await this.readyCheckouts(customerId, isPaddleCheckout);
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

  private async readyCheckouts<T extends PaddleTransaction>(
    customerId: string,
    guard: Guard<T>
  ): Promise<T[]> {
    const query = new URLSearchParams({
      customer_id: customerId,
      status: 'ready',
      per_page: '200',
    });
    const ready = await this.api.list(
      `/transactions?${query.toString()}`,
      guard
    );
    requireUniqueRows(ready);
    for (const row of ready) checkReady(row, customerId);
    return [...ready].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }

  async closeCheckouts(customerId: string): Promise<SubscriptionChange | null> {
    await this.cancelCheckouts(
      await this.readyCheckouts(customerId, isPaddleTransaction)
    );
    return await this.readLiveSubscription(customerId);
  }

  async readLiveSubscription(
    customerId: string
  ): Promise<SubscriptionChange | null> {
    const live = await this.liveSubscription(customerId);
    return live === null ? null : this.changeOf(live);
  }

  async startCheckout(input: StartCheckoutInput): Promise<StartCheckoutResult> {
    const customer = input.customerId ?? (await this.mintCustomer(input));
    const change = await this.readLiveSubscription(customer);
    if (change !== null) {
      return { kind: 'live_subscription', customerId: customer, change };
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
    const paidMeanwhile = await this.readLiveSubscription(customer);
    if (paidMeanwhile !== null) {
      return {
        kind: 'live_subscription',
        customerId: customer,
        change: paidMeanwhile,
      };
    }
    const price = await this.priceFor(spec.catalogPriceId);
    const transaction = await this.api.data(
      'POST',
      '/transactions',
      isPaddleCheckout,
      {
        items: [checkoutItemFor(price, input.trialEligible)],
        customer_id: customer,
        collection_mode: 'automatic',
        custom_data: { [PADDLE_CUSTOM_DATA.accountId]: input.accountId },
      }
    );
    checkReady(transaction, customer);
    if (!chargesFor(transaction, pick))
      throw new Error('paddle: checkout does not match the selected plan');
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
    if (PADDLE_SUBSCRIPTION_CALLBACK_EVENTS[event.event_type] !== true) {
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
      event.event_type === PADDLE_SUBSCRIPTION_ENDED_EVENT
        ? { ...subscription, status: 'canceled' }
        : subscription
    );
    return change === null
      ? { kind: 'ignored' }
      : { kind: 'subscription', ...change };
  }

  async readSubscription(subscriptionId: string) {
    const subscription = await this.current(subscriptionId);
    return subscription === null ? null : this.changeOf(subscription);
  }

  listSubscriptions(
    request: SubscriptionListRequest
  ): Promise<SubscriptionListPage> {
    return listPaddleSubscriptions(this.api, request);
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
    const change = await this.readSubscription(subscriptionId);
    if (change === null || !isSubscriptionLive(change.subscription.status)) {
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
    subscription: PaddleSubscription
  ): SubscriptionChange | null {
    const customerId = readString(subscription.customer_id);
    if (customerId === null) return null;
    return {
      provider: this.provider,
      customerId,
      subscriptionId: subscription.id,
      offerPriceKey: this.offerPriceKey(subscription),
      subscription: toSubscription(subscription),
      ...paddlePriceFields(subscription),
      ...paddleChangedAt(subscription),
    };
  }
}
