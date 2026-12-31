import { afterEach, expect, test } from 'bun:test';
import { context, metrics, propagation, trace } from '@opentelemetry/api';
import {
  AggregationTemporality,
  InMemoryMetricExporter,
} from '@opentelemetry/sdk-metrics';
import { InMemorySpanExporter } from '@opentelemetry/sdk-trace-base';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { createWorkerTelemetry } from '@platform/observability-server/worker-worker';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import { createSubscriptionProviders } from '@platform/payments-shared/providers';
import type {
  CallbackResult,
  SubscriptionBilling,
} from '@platform/payments-shared/subscription';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import { AUTH_TABLES } from '@product/auth-shared/tables';
import { BillingApp } from '@product/billing-server/billing-app';
import { recordReconciliationRound } from '@product/billing-server/reconciliation-metrics';
import { CustomerLinks } from '@product/billing-shared/customer-links';
import { BILLING_TABLES } from '@product/billing-shared/tables';

const NOW = Date.parse('2026-10-01T00:00:00.000Z');

afterEach(() => {
  metrics.disable();
  trace.disable();
  propagation.disable();
  context.disable();
});

const RENEWED: CallbackResult = {
  kind: 'subscription',
  provider: 'stub',
  customerId: 'cus_alice',
  subscriptionId: 'sub_alice',
  offerPriceKey: 'subscription_monthly',
  subscription: {
    status: 'active',
    periodEndMs: NOW + 30 * 86_400_000,
    endsAtPeriodEnd: false,
  },
};

function stubProvider(): SubscriptionBilling {
  const outside = () => Promise.reject(new Error('outside this fixture'));
  return {
    provider: 'stub',
    startCheckout: outside,
    openPortal: outside,
    cancelSubscription: outside,
    refundPayment: outside,
    readSubscription: async () => null,
    listSubscriptions: async () => ({ subscriptions: [], cursor: null }),
    readPaidCheckout: async () => null,
    closeCheckouts: async () => null,
    readLiveSubscription: async () => null,
    readPayments: async () => [],
    readCallback: async () => RENEWED,
  };
}

function telemetry() {
  const exporter = new InMemoryMetricExporter(
    AggregationTemporality.CUMULATIVE
  );
  const runtime = createWorkerTelemetry({
    serviceName: 'webhook-timeliness-test',
    serviceVersion: '1',
    environment: 'staging',
    buildSha: 'abc',
    exporter: new InMemorySpanExporter(),
    metricExporter: exporter,
  });
  const points = async (name: string) => {
    await runtime.forceFlush();
    return (
      exporter
        .getMetrics()
        .flatMap((r) => r.scopeMetrics.flatMap((m) => m.metrics))
        .find((m) => m.descriptor.name === name)
        ?.dataPoints.map(
          (p) =>
            `${String(p.attributes['app.outcome'] ?? '')}=${String(p.value)}`
        )
        .sort() ?? []
    );
  };
  return { runtime, points };
}

test('a webhook that changes the subscription is first; repeating it after the change is late', async () => {
  const { runtime, points } = telemetry();
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  try {
    await reconcileSqliteSchema(
      db,
      registerTables([...AUTH_TABLES, ...BILLING_TABLES])
    );
    await reconcileSqliteSchema(db, syncEngineServerSchema);
    await reconcileOutbox(db);
    let ids = 0;
    const createId = () => `id-${++ids}`;
    await new CustomerLinks(db).link({
      accountId: 'alice',
      provider: 'stub',
      customerId: 'cus_alice',
      now: () => NOW,
      createId,
    });
    const app = new BillingApp({
      getSqlClient: () => db,
      clock: { now: () => NOW },
      createId,
      log: createNoopLogger(),
      billing: createSubscriptionProviders({
        all: [stubProvider()],
        checkout: 'stub',
      }),
      notifyUser: async () => {},
    }).build();
    for (const delivery of [1, 2])
      expect(
        (
          await app.request('/billing/callback/stub', {
            method: 'POST',
            body: JSON.stringify({ delivery }),
          })
        ).status
      ).toBe(200);
    expect(await points('billing.webhook.timeliness')).toEqual([
      'first=1',
      'late=1',
    ]);
  } finally {
    await db.disconnect();
    await runtime.shutdown();
  }
});

test('a reconciliation round reports its ages in seconds, never a negative backlog, and no age it does not know', async () => {
  const { runtime, points } = telemetry();
  try {
    recordReconciliationRound({
      outcome: 'provider_unavailable',
      backlog: -3,
      oldestUnreconciledAgeMs: 120_000,
      lastFullScanAgeMs: Number.NaN,
      providerUnavailableMs: 1_800_000,
    });
    expect(await points('billing.reconciliation.rounds')).toEqual([
      'provider_unavailable=1',
    ]);
    expect(await points('billing.reconciliation.backlog')).toEqual(['=0']);
    expect(await points('billing.reconciliation.oldest.age')).toEqual(['=120']);
    expect(await points('billing.reconciliation.scan.age')).toEqual([]);
    expect(await points('billing.provider.unavailable')).toEqual(['=1800']);
  } finally {
    await runtime.shutdown();
  }
});
