import { afterEach, describe, expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createSubscriptionProviders } from '@platform/payments-shared/providers';
import type {
  StartCheckoutInput,
  SubscriptionBilling,
} from '@platform/payments-shared/subscription';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { resultRunnerRegistry } from '@platform/sync-engine-results-shared/result-runner';
import { createExternalReads } from '@platform/sync-engine-server/external-reads';
import { runQuery } from '@platform/sync-engine-server/run-query';
import { queryRegistry } from '@platform/sync-engine-shared/queries-registry';
import { startCheckout } from '@product/billing-shared/billing-operations';
import {
  BillingSummary,
  type BillingSummaryValue,
  billingSummary,
} from '@product/billing-shared/billing-summary-query';
import { billingSummaryRunner } from '../src/billing-summary-runner';
import { engineScope, NOW_MS } from './billing-engine';
import { linkCustomer, stubProvider } from './stub-provider';

const engines = engineScope();

afterEach(engines.closeAll);

async function storeSubscription(db: SqlClient, status: string): Promise<void> {
  await linkCustomer(db, 'stub', 'cus_1');
  await db.run(
    sql`INSERT INTO billing_subscriptions (id, account_id, provider, provider_subscription_id, status, current_period_end)
        VALUES (${'stub:sub_1'}, ${'acc_1'}, ${'stub'}, ${'sub_1'}, ${status}, ${'2025-01-01T00:00:00.000Z'})`
  );
}

async function storePayment(db: SqlClient): Promise<void> {
  await linkCustomer(db, 'stub', 'cus_1');
  await db.run(
    sql`INSERT INTO billing_payment_evidence (id, account_id, provider, payment_id, paid_at, amount_minor, currency, refunded_minor, erase_by)
        VALUES (${'stub:pay_1'}, ${'acc_1'}, ${'stub'}, ${'pay_1'}, ${'2025-01-01T00:00:00.000Z'}, ${700}, ${'usd'}, ${0}, ${'2032-01-01T00:00:00.000Z'})`
  );
}

async function summaryOf(
  db: SqlClient,
  adapter: SubscriptionBilling
): Promise<BillingSummaryValue> {
  const time = createHarnessClock({ startMs: NOW_MS });
  const providers = createSubscriptionProviders({
    all: [adapter],
    checkout: adapter.provider,
  });
  const response = await runQuery(
    {
      db,
      registry: queryRegistry([billingSummary]),
      runners: resultRunnerRegistry([billingSummaryRunner(() => providers)]),
      composed: {
        external: createExternalReads({
          now: time.clock.now,
          timers: time.timers,
        }),
        timers: time.timers,
      },
      auth: {
        actorId: 'acc_1',
        accountId: 'acc_1',
        isAnon: false,
        deviceId: 'device-1',
        now: () => new Date(time.clock.now()),
      },
      nextCheckpoint: () => '1',
    },
    { name: billingSummary.name, params: {} }
  );
  if (response.status !== 'ok' || !('result' in response))
    throw new Error(`unexpected ${response.status}`);
  return BillingSummary.parse(response.result.value);
}

type History = {
  readonly name: string;
  readonly seed: (db: SqlClient) => Promise<void>;
  readonly trialLeft: boolean;
};

const HISTORIES: readonly History[] = [
  {
    name: 'someone who never reached checkout',
    seed: async () => undefined,
    trialLeft: true,
  },
  {
    name: 'someone who left checkout without paying',
    seed: (db) => linkCustomer(db, 'stub', 'cus_1'),
    trialLeft: true,
  },
  {
    name: 'someone whose subscription ended',
    seed: (db) => storeSubscription(db, 'ended'),
    trialLeft: false,
  },
  {
    name: 'someone whose first payment is unfinished',
    seed: (db) => storeSubscription(db, 'incomplete'),
    trialLeft: false,
  },
  {
    name: 'someone who paid for a subscription that was never recorded',
    seed: storePayment,
    trialLeft: false,
  },
];

describe('one free trial per person', () => {
  for (const { name, seed, trialLeft } of HISTORIES) {
    test(`the subscription offer tells ${name} what checkout then does`, async () => {
      const inputs: StartCheckoutInput[] = [];
      const adapter = stubProvider({
        startCheckout: async (input) => {
          inputs.push(input);
          return {
            kind: 'checkout',
            customerId: input.customerId ?? 'cus_1',
            url: 'https://pay.test/cs_1',
          };
        },
      });
      const engine = await engines.open({ adapters: [adapter] });
      await seed(engine.db);

      const told = await summaryOf(engine.db, adapter);
      await engine.run(startCheckout, {
        returnUrl: 'https://app.test/more/billing',
      });

      expect(told.trialEligible).toBe(trialLeft);
      expect(inputs.map((input) => input.trialEligible)).toEqual([trialLeft]);
    });
  }
});
