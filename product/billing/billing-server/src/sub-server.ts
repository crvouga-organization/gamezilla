import { assert } from '@platform/assert-shared/singleton';
import { createLogger } from '@platform/logger-shared/logger';
import type { SubscriptionProviders } from '@platform/payments-shared/providers';
import type { CreateId } from '@platform/uuid-shared/create-id';
import { defineSubServer } from '@product/app-module-shared/server';
import { notifyUserChannels } from '@product/app-root-server/notify-user-channels';
import type { ExternalReadsAccess } from '@product/app-root-server/server-hosts';
import { apiRequestAsyncLocalStorage } from '@product/app-root-shared/request-scope';
import { BILLING_EXTERNAL_SOURCE } from '@product/billing-shared/billing-summary-query';
import { BILLING_TELEMETRY } from '@product/billing-shared/telemetry';
import { registerBillingPrivacyConsumers } from './account-privacy-consumers';
import { BillingApp } from './billing-app';
import {
  BILLING_EVENT_SOURCE_PREFIX,
  billingEventHandler,
} from './billing-event-handler';
import type { BillingServices } from './billing-execution';
import { billingExecutors } from './billing-executors';
import { billingLiveReadKey } from './billing-reads';
import { billingSummaryRunner } from './billing-summary-runner';
import { registerCheckoutSettlement } from './checkout-settlement-consumer';
import { registerPaymentAccessCheck } from './payment-access-consumer';
import { registerSubscriptionDiscovery } from './subscription-discovery-consumer';
import { registerSubscriptionRecheck } from './subscription-recheck-consumer';
import { registerSubscriptionShown } from './subscription-shown';

function billingServices(
  billing: SubscriptionProviders | null,
  externalReads: ExternalReadsAccess
): BillingServices {
  return {
    billing,
    notifier: (sql, now) => async (accountId, label, tables) => {
      for (const provider of billing?.byId.keys() ?? [])
        externalReads()?.invalidate(billingLiveReadKey(provider, accountId));
      await notifyUserChannels([accountId], label, {
        tables: tables.includes('billing_subscriptions')
          ? [...tables, BILLING_EXTERNAL_SOURCE]
          : tables,
        sql,
        now,
        numbers: 'stored',
      });
    },
  };
}

function createBillingSubApp(
  billing: SubscriptionProviders | null,
  now: () => number,
  createId: CreateId,
  externalReads: ExternalReadsAccess
) {
  const getSqlClient = () => {
    const s = apiRequestAsyncLocalStorage.getStore();
    assert.defined(s, 'billing: request store missing');
    return s.sqlClient;
  };
  const notifier = billingServices(billing, externalReads).notifier;
  return new BillingApp({
    getSqlClient,
    billing,
    createId,
    clock: { now },
    log: createLogger({ name: 'billing', now }),
    notifyUser: (accountId, label, tables) =>
      notifier(getSqlClient(), now)(accountId, label, tables),
  }).build();
}

export function createBillingServer(
  billing: SubscriptionProviders | null,
  externalReads: ExternalReadsAccess = () => null
) {
  const services = billingServices(billing, externalReads);
  return defineSubServer({
    telemetryEvents: BILLING_TELEMETRY,
    name: 'billing',
    registerOutbox: (registry) => {
      registerBillingPrivacyConsumers(registry, billing);
      registerSubscriptionRecheck(registry, billing);
      registerSubscriptionDiscovery(registry, billing);
      registerCheckoutSettlement(registry, billing);
      registerPaymentAccessCheck(registry);
      registerSubscriptionShown(registry);
    },
    queryRunners: [billingSummaryRunner(() => billing)],
    mutationExecutors: billingExecutors(services),
    externalEventHandlers: [
      {
        prefix: BILLING_EVENT_SOURCE_PREFIX,
        handler: (ctx) => {
          const now = ctx.now;
          return billingEventHandler({
            getSqlClient: () => ctx.sql,
            billing,
            createId: ctx.createId,
            clock: { now },
            log: createLogger({ name: 'billing', now }),
            notifyUser: services.notifier(ctx.sql, now),
          });
        },
      },
    ],
    routes: (ctx) =>
      createBillingSubApp(
        billing,
        () => ctx.clock.now(),
        ctx.createId,
        externalReads
      ),
  });
}
