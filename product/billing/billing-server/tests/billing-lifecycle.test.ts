import { afterEach, expect, test } from 'bun:test';
import { context, metrics, propagation, trace } from '@opentelemetry/api';
import {
  AggregationTemporality,
  InMemoryMetricExporter,
} from '@opentelemetry/sdk-metrics';
import { InMemorySpanExporter } from '@opentelemetry/sdk-trace-base';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createNoopLogger, type Logger } from '@platform/logger-shared/logger';
import { createWorkerTelemetry } from '@platform/observability-server/worker-worker';
import { BILLING_LIFECYCLE_METRICS } from '@platform/observability-shared/billing-metrics';
import { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import { createSubscriptionProviders } from '@platform/payments-shared/providers';
import type {
  StartCheckoutInput,
  SubscriptionChange,
} from '@platform/payments-shared/subscription';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';
import { startCheckout } from '@product/billing-shared/billing-operations';
import { SUBSCRIPTION_DELIVERY } from '@product/billing-shared/durable-billing-ids';
import { registerBillingPrivacyConsumers } from '../src/account-privacy-consumers';
import { applySubscriptionChange } from '../src/apply-subscription-change';
import { confirmPaidCheckout } from '../src/confirm-paid-checkout';
import { dbScope, offerBilling } from './billing-db';
import { engineScope } from './billing-engine';
import { stubProvider } from './stub-provider';

const RETURN = { returnUrl: 'https://app.test/more/billing' };
const NOW = 1_800_000_000_000;

const engines = engineScope();
const dbs = dbScope();

afterEach(async () => {
  await engines.closeAll();
  await dbs.closeAll();
});

type ExportedMetrics = ReturnType<InMemoryMetricExporter['getMetrics']>;

function lastMetricValue(exported: ExportedMetrics, name: string) {
  return exported
    .flatMap((resource) => resource.scopeMetrics)
    .flatMap((scope) => scope.metrics)
    .find((metric) => metric.descriptor.name === name)
    ?.dataPoints.at(-1)?.value;
}

async function openCapturingCheckoutEngine() {
  const inputs: StartCheckoutInput[] = [];
  const engine = await engines.open({
    adapters: [
      stubProvider({
        startCheckout: async (input) => {
          inputs.push(input);
          return {
            kind: 'checkout',
            customerId: input.customerId ?? 'cus_1',
            url: 'https://pay.test/cs_1',
          };
        },
      }),
    ],
  });
  return { engine, inputs };
}

async function readStoredPriceAndDispute(db: SqlClient, id: string) {
  const [row] = await db.query(
    sql<{
      price_key: string | null;
      currency: string | null;
      unit_amount_minor: number | null;
      price_version: string | null;
      provider_price_id: string | null;
      disputed_at: string | null;
    }>`SELECT price_key, currency, unit_amount_minor, price_version, provider_price_id, disputed_at FROM billing_subscriptions WHERE id = ${id}`
  );
  return row;
}

test('startCheckout forwards subscription_yearly, currency, and promotionCode', async () => {
  const { engine, inputs } = await openCapturingCheckoutEngine();
  const result = await engine.run(startCheckout, {
    ...RETURN,
    priceKey: 'subscription_yearly',
    currency: 'eur',
    promotionCode: 'LAUNCH20',
  });
  expect(result.outcome?.phase).toBe('needs_action');
  expect(inputs).toHaveLength(1);
  expect(inputs[0]).toMatchObject({
    priceKey: 'subscription_yearly',
    currency: 'eur',
    promotionCode: 'LAUNCH20',
    trialEligible: true,
  });
});

test('startCheckout defaults priceKey to subscription_monthly when omitted', async () => {
  const { engine, inputs } = await openCapturingCheckoutEngine();
  const result = await engine.run(startCheckout, RETURN);
  expect(result.outcome?.phase).toBe('needs_action');
  expect(inputs[0]?.priceKey).toBe('subscription_monthly');
});

test('startCheckout rejects an invalid priceKey without calling the provider', async () => {
  const { engine, inputs } = await openCapturingCheckoutEngine();
  const result = await engine.run(startCheckout, {
    ...RETURN,
    priceKey: 'nonexistent_price',
  });
  expect(result.outcome).toEqual({
    phase: 'rejected',
    code: 'invalid_price_key',
    message: 'Requested billing interval is not available.',
  });
  expect(inputs).toEqual([]);
});

test('repeat-trial guard sets trialEligible true for a first-time account', async () => {
  const { engine, inputs } = await openCapturingCheckoutEngine();
  const result = await engine.run(startCheckout, RETURN);
  expect(result.outcome?.phase).toBe('needs_action');
  expect(inputs[0]?.trialEligible).toBe(true);
});

test('repeat-trial guard sets trialEligible false for a returning user with an ended subscription', async () => {
  const { engine, inputs } = await openCapturingCheckoutEngine();
  await engine.db.run(
    sql`INSERT INTO billing_subscriptions (id, account_id, provider, provider_subscription_id, status, current_period_end)
        VALUES (${'stub:sub_ended'}, ${'acc_1'}, ${'stub'}, ${'sub_ended'}, ${'ended'}, ${'2025-01-01T00:00:00.000Z'})`
  );
  const result = await engine.run(startCheckout, RETURN);
  expect(result.outcome?.phase).toBe('needs_action');
  expect(inputs[0]?.trialEligible).toBe(false);
});

test('repeat-trial guard sets trialEligible false for a returning user with prior payment evidence', async () => {
  const { engine, inputs } = await openCapturingCheckoutEngine();
  await engine.db.run(
    sql`INSERT INTO billing_payment_evidence (id, account_id, provider, payment_id, paid_at, amount_minor, currency, refunded_minor, erase_by, legal_purpose, legal_end_condition)
        VALUES (${'stub:pay_1'}, ${'acc_1'}, ${'stub'}, ${'pay_1'}, ${'2025-01-01T00:00:00.000Z'}, ${700}, ${'usd'}, ${0}, ${'2032-01-01T00:00:00.000Z'}, ${'tax'}, ${'retention_elapsed'})`
  );
  const result = await engine.run(startCheckout, RETURN);
  expect(result.outcome?.phase).toBe('needs_action');
  expect(inputs[0]?.trialEligible).toBe(false);
});

test('applySubscriptionChange persists and preserves price and dispute columns', async () => {
  const db = await dbs.open();
  await offerBilling(db, true);
  const time = createHarnessClock({ startMs: NOW });
  const disputedAtMs = NOW - 60_000;
  const fullChange: SubscriptionChange = {
    provider: 'stub',
    customerId: 'cus_1',
    subscriptionId: 'sub_1',
    offerPriceKey: 'subscription_yearly',
    currency: 'eur',
    unitAmountMinor: 5590,
    priceVersion: '2026-12',
    providerPriceId: 'price_eur_yearly_v1',
    disputedAtMs,
    subscription: {
      status: 'active',
      periodEndMs: NOW + 86_400_000,
      endsAtPeriodEnd: false,
    },
  };
  expect(
    await applySubscriptionChange({
      sql: db,
      clock: time.clock,
      accountId: 'acc_1',
      change: fullChange,
      readAtMs: NOW,
    })
  ).toBe(true);
  const expected = {
    price_key: 'subscription_yearly',
    currency: 'eur',
    unit_amount_minor: 5590,
    price_version: '2026-12',
    provider_price_id: 'price_eur_yearly_v1',
    disputed_at: new Date(disputedAtMs).toISOString(),
  };
  expect(await readStoredPriceAndDispute(db, 'stub:sub_1')).toEqual(expected);

  await applySubscriptionChange({
    sql: db,
    clock: time.clock,
    accountId: 'acc_1',
    change: {
      provider: 'stub',
      customerId: 'cus_1',
      subscriptionId: 'sub_1',
      offerPriceKey: 'subscription_yearly',
      subscription: {
        status: 'active',
        periodEndMs: NOW + 172_800_000,
        endsAtPeriodEnd: false,
      },
    },
    readAtMs: NOW + 1000,
  });
  expect(await readStoredPriceAndDispute(db, 'stub:sub_1')).toEqual(expected);
});

// regression: won-dispute-warning-never-clears
test('a dispute settled for the shop clears the open dispute', async () => {
  const db = await dbs.open();
  await offerBilling(db, true);
  const time = createHarnessClock({ startMs: NOW });
  const change: SubscriptionChange = {
    provider: 'stub',
    customerId: 'cus_1',
    subscriptionId: 'sub_1',
    offerPriceKey: 'subscription_yearly',
    subscription: {
      status: 'active',
      periodEndMs: NOW + 86_400_000,
      endsAtPeriodEnd: false,
    },
  };
  const disputedAfter = async (
    patch: Pick<SubscriptionChange, 'disputedAtMs'>,
    readAtMs: number
  ) => {
    await applySubscriptionChange({
      sql: db,
      clock: time.clock,
      accountId: 'acc_1',
      change: { ...change, ...patch },
      readAtMs,
    });
    return (await readStoredPriceAndDispute(db, 'stub:sub_1'))?.disputed_at;
  };
  const opened = new Date(NOW).toISOString();
  expect(await disputedAfter({ disputedAtMs: NOW }, NOW)).toBe(opened);
  expect(await disputedAfter({}, NOW + 1000)).toBe(opened);
  expect(await disputedAfter({ disputedAtMs: null }, NOW + 2000)).toBeNull();
});

test('applySubscriptionChange defaults new columns to null when omitted', async () => {
  const db = await dbs.open();
  const time = createHarnessClock({ startMs: NOW });
  await applySubscriptionChange({
    sql: db,
    clock: time.clock,
    accountId: 'acc_1',
    change: {
      provider: 'stub',
      customerId: 'cus_2',
      subscriptionId: 'sub_2',
      offerPriceKey: 'subscription_monthly',
      subscription: {
        status: 'active',
        periodEndMs: NOW + 86_400_000,
        endsAtPeriodEnd: false,
      },
    },
    readAtMs: NOW,
  });
  expect(await readStoredPriceAndDispute(db, 'stub:sub_2')).toEqual({
    price_key: 'subscription_monthly',
    currency: null,
    unit_amount_minor: null,
    price_version: null,
    provider_price_id: null,
    disputed_at: null,
  });
});

async function runLifecycleMetricScenario() {
  const live: SubscriptionChange = {
    provider: 'stub',
    customerId: 'cus_m',
    subscriptionId: 'sub_m',
    offerPriceKey: 'subscription_monthly',
    subscription: {
      status: 'active',
      periodEndMs: NOW + 86_400_000,
      endsAtPeriodEnd: false,
    },
  };
  const provider = stubProvider({
    startCheckout: async () => ({
      kind: 'checkout',
      customerId: 'cus_m',
      url: 'https://pay.test/cs_m',
    }),
    readPaidCheckout: async () => ({ accountId: 'acc_1', change: live }),
    readSubscription: async () => live,
  });
  const engine = await engines.open({ adapters: [provider] });
  const ports = createHarnessAdapters({ seed: 21 });
  await engine.run(startCheckout, RETURN);
  const confirmed = await confirmPaidCheckout({
    deps: {
      getSqlClient: () => engine.db,
      clock: ports.clock,
      createId: ports.createId,
      log: createNoopLogger(),
      billing: createSubscriptionProviders({
        all: [provider],
        checkout: 'stub',
      }),
      notifyUser: async () => {},
    },
    provider,
    accountId: 'acc_1',
    sessionId: 'cs_m',
  });
  expect(confirmed).toEqual({ kind: 'confirmed' });
  const disputed: SubscriptionChange = {
    ...live,
    disputedAtMs: NOW + 5000,
    subscription: { ...live.subscription, status: 'delinquent' },
  };
  for (const offset of [5000, 6000]) {
    await applySubscriptionChange({
      sql: engine.db,
      clock: ports.clock,
      accountId: 'acc_1',
      change: disputed,
      readAtMs: NOW + offset,
    });
  }
}

test('emits checkout started, checkout confirmed, disputes, and payment failed metrics', async () => {
  const exporter = new InMemoryMetricExporter(
    AggregationTemporality.CUMULATIVE
  );
  const telemetry = createWorkerTelemetry({
    serviceName: 'billing-lifecycle-test',
    serviceVersion: '0.0.0',
    environment: 'test',
    buildSha: 'test',
    exporter: new InMemorySpanExporter(),
    metricExporter: exporter,
  });
  try {
    await runLifecycleMetricScenario();
    await telemetry.forceFlush();
    const exported = exporter.getMetrics();
    expect(
      lastMetricValue(exported, BILLING_LIFECYCLE_METRICS.checkoutStarted.name)
    ).toBe(1);
    expect(
      lastMetricValue(
        exported,
        BILLING_LIFECYCLE_METRICS.checkoutConfirmed.name
      )
    ).toBe(1);
    expect(
      lastMetricValue(exported, BILLING_LIFECYCLE_METRICS.disputes.name)
    ).toBe(1);
    expect(
      lastMetricValue(exported, BILLING_LIFECYCLE_METRICS.paymentFailed.name)
    ).toBe(1);
  } finally {
    await telemetry.shutdown();
    metrics.disable();
    trace.disable();
    context.disable();
    propagation.disable();
  }
});

function capturingLogger() {
  const warnings: { msg: string; fields: Record<string, unknown> }[] = [];
  const base = createNoopLogger();
  const logger: Logger = {
    ...base,
    warn: (msg, fields) => {
      warnings.push({ msg, fields: fields ?? {} });
    },
    child: () => logger,
  };
  return { logger, warnings };
}

test('account deletion logs structured warning for apple and google while completing closure', async () => {
  const db = await dbs.open();
  const ports = createHarnessAdapters({ seed: 33 });
  const { logger, warnings } = capturingLogger();
  const registry = new OutboxConsumerRegistry();
  registerBillingPrivacyConsumers(
    registry,
    createSubscriptionProviders({
      all: [
        stubProvider({ provider: 'apple' }),
        stubProvider({ provider: 'google' }),
      ],
      checkout: 'apple',
    }),
    logger
  );
  const close = registry.get(SUBSCRIPTION_DELIVERY.close);
  for (const [provider, subId, cusId] of [
    ['apple', 'sub_apple_1', 'cus_apple_1'],
    ['google', 'sub_google_1', 'cus_google_1'],
  ] as const) {
    await db.run(
      sql`INSERT INTO billing_account_closures (id, account_id, provider, subscription_id, customer_id, confirmed_at, cancellation_status)
          VALUES (${`${provider}:${subId}`}, ${'acc_store'}, ${provider}, ${subId}, ${cusId}, ${'2026-12-01T00:00:00.000Z'}, ${'pending'})`
    );
    await db.transaction((tx) =>
      Promise.resolve(
        close?.handler(
          { tx, clock: ports.clock, createId: ports.createId },
          {
            accountId: 'acc_store',
            provider,
            subscriptionId: subId,
            customerId: cusId,
          }
        )
      )
    );
  }
  expect(warnings.map((w) => w.fields)).toEqual([
    expect.objectContaining({ provider: 'apple', store: 'App Store' }),
    expect.objectContaining({ provider: 'google', store: 'Google Play' }),
  ]);
  expect(
    await db.query(
      sql<{
        provider: string;
        cancellation_status: string;
      }>`SELECT provider, cancellation_status FROM billing_account_closures WHERE account_id = ${'acc_store'} ORDER BY provider`
    )
  ).toEqual([
    { provider: 'apple', cancellation_status: 'complete' },
    { provider: 'google', cancellation_status: 'complete' },
  ]);
});
