import { afterEach, describe, expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  createSubscriptionProviders,
  type SubscriptionProviders,
} from '@platform/payments-shared/providers';
import type { SubscriptionChange } from '@platform/payments-shared/subscription';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { withScopedRequestCache } from '@platform/sql-client-shared/statement-cache';
import sql, { type Sql } from '@platform/sql-shared/sql';
import { resultRunnerRegistry } from '@platform/sync-engine-results-shared/result-runner';
import { createExternalReads } from '@platform/sync-engine-server/external-reads';
import { runQuery } from '@platform/sync-engine-server/run-query';
import { queryRegistry } from '@platform/sync-engine-shared/queries-registry';
import { ownExternalAccounts } from '@product/auth-shared/own-external-accounts-query';
import { billingSummary } from '@product/billing-shared/billing-summary-query';
import { mySubscription } from '@product/billing-shared/my-subscription-query';
import { billingSummaryRunner } from '../src/billing-summary-runner';
import { dbScope, offerBilling } from './billing-db';
import { linkCustomer, stubProvider } from './stub-provider';

const NOW = 1_800_000_000_000;

const LIVE: SubscriptionChange = {
  provider: 'stub',
  customerId: 'cus_paid',
  subscriptionId: 'sub_paid',
  offerPriceKey: 'subscription_monthly',
  subscription: {
    status: 'trialing',
    periodEndMs: NOW + 86_400_000,
    endsAtPeriodEnd: false,
  },
};

const dbs = dbScope();

afterEach(dbs.closeAll);

const ACCOUNT = { actorId: 'acc_1', accountId: 'acc_1', isAnon: false };
const GUEST = { actorId: 'acc_1', accountId: null, isAnon: true };

type SummaryArgs = {
  readonly reading: SubscriptionChange | null | 'down';
  readonly linked: boolean;
  readonly stored?: string;
  readonly db?: SqlClient;
  readonly time?: ReturnType<typeof createHarnessClock>;
  readonly external?: ReturnType<typeof createExternalReads>;
  readonly asked?: string[];
};

async function seeded(args: SummaryArgs) {
  const db = args.db ?? (await dbs.open());
  await offerBilling(db, true);
  const time = args.time ?? createHarnessClock({ startMs: NOW });
  const asked = args.asked ?? [];
  const provider = stubProvider({
    readLiveSubscription: async (customerId) => {
      asked.push(customerId);
      if (args.reading === 'down') throw new Error('provider down');
      return args.reading;
    },
  });
  const providers = createSubscriptionProviders({
    all: [provider],
    checkout: 'stub',
  });
  if (args.linked) await linkCustomer(db, 'stub', 'cus_paid');
  if (args.stored !== undefined)
    await db.run(
      sql`INSERT INTO billing_subscriptions (id, account_id, provider, provider_subscription_id, status, current_period_end) VALUES (${'stub:sub_1'}, ${'acc_1'}, ${'stub'}, ${'sub_1'}, ${args.stored}, ${'2999-01-01T00:00:00.000Z'})`
    );
  const external =
    args.external ??
    createExternalReads({ now: time.clock.now, timers: time.timers });
  return { db, time, asked, providers, external };
}

async function answer(args: SummaryArgs, auth: typeof ACCOUNT | typeof GUEST) {
  const { db, time, asked, providers, external } = await seeded(args);
  const response = await ask({ db, time, providers, external, auth });
  return { response, asked, db };
}

function ask(args: {
  readonly db: SqlClient;
  readonly providers: SubscriptionProviders;
  readonly time: ReturnType<typeof createHarnessClock>;
  readonly external: ReturnType<typeof createExternalReads>;
  readonly auth: typeof ACCOUNT | typeof GUEST;
}) {
  const { db, providers, time, external, auth } = args;
  return runQuery(
    {
      db,
      registry: queryRegistry([billingSummary]),
      runners: resultRunnerRegistry([billingSummaryRunner(() => providers)]),
      composed: { external, timers: time.timers },
      auth: {
        ...auth,
        deviceId: 'device-1',
        now: () => new Date(time.clock.now()),
      },
      nextCheckpoint: () => '1',
    },
    { name: 'billingSummary', params: {} }
  );
}

async function summarize(args: SummaryArgs) {
  const { response, asked, db } = await answer(args, ACCOUNT);
  if (response.status !== 'ok' || !('result' in response))
    throw new Error(`unexpected ${response.status}`);
  return {
    value: response.result.value,
    asOf: response.result.sourceAsOf,
    asked,
    db,
  };
}

describe('billingSummary', () => {
  test('a caller without an account is denied before any provider is asked', async () => {
    // regression: billing-summary-unauthorized
    const { response, asked } = await answer(
      { reading: LIVE, linked: true },
      GUEST
    );
    expect([response.status, asked]).toEqual(['denied', []]);
  });

  test('a confirmed subscription is answered from the materialized row without a provider read', async () => {
    const { value, asOf, asked } = await summarize({
      reading: null,
      linked: true,
      stored: 'active',
    });
    expect(value).toMatchObject({
      confirmedBy: 'materialized',
      subscription: { status: 'active' },
    });
    expect(asOf).toBeNull();
    expect(asked).toEqual([]);
  });

  test('an unconfirmed account is answered from the provider with its read time as the source currency', async () => {
    const { value, asOf, asked } = await summarize({
      reading: LIVE,
      linked: true,
    });
    expect(value).toMatchObject({
      confirmedBy: 'provider',
      subscription: { status: 'trialing', price_key: 'subscription_monthly' },
      trialEligible: false,
    });
    expect(asOf).toBe(new Date(NOW).toISOString());
    expect(asked).toEqual(['cus_paid']);
  });

  test('reading never writes the materialized state', async () => {
    const { db } = await summarize({ reading: LIVE, linked: true });
    expect(
      await db.query(sql<{ id: string }>`SELECT id FROM billing_subscriptions`)
    ).toEqual([]);
  });

  test('an account that never reached checkout costs the provider nothing', async () => {
    const { value, asked } = await summarize({ reading: LIVE, linked: false });
    expect(value).toEqual({
      subscription: null,
      confirmedBy: 'materialized',
      trialEligible: true,
    });
    expect(asked).toEqual([]);
  });
});

describe('billingSummary, reading the provider repeatedly or not at all', () => {
  test('devices share one provider read inside its freshness window', async () => {
    const time = createHarnessClock({ startMs: NOW });
    const external = createExternalReads({
      now: time.clock.now,
      timers: time.timers,
    });
    const asked: string[] = [];
    const { db } = await summarize({
      reading: LIVE,
      linked: true,
      time,
      external,
      asked,
    });
    await summarize({
      reading: LIVE,
      linked: false,
      time,
      external,
      asked,
      db,
    });
    expect(asked).toEqual(['cus_paid']);
  });

  test('a provider outage falls back to the materialized state instead of failing', async () => {
    const { value, asOf } = await summarize({ reading: 'down', linked: true });
    expect(value).toEqual({
      subscription: null,
      confirmedBy: 'materialized',
      trialEligible: true,
    });
    expect(asOf).toBeNull();
  });
});

function byRound(db: SqlClient) {
  const rounds: string[][] = [];
  let waiting: { sql: string; answer: () => void }[] = [];
  const release = async (): Promise<void> => {
    for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
    const round = waiting;
    waiting = [];
    rounds.push(round.map((held) => held.sql));
    for (const held of round) held.answer();
  };
  const counted: SqlClient = {
    connect: () => db.connect(),
    disconnect: () => db.disconnect(),
    run: (statement) => db.run(statement),
    prepare: (statement) => db.prepare(statement),
    transaction: (fn, mode) => db.transaction(fn, mode),
    query: <T extends Record<string, unknown>>(statement: Sql<T>) =>
      new Promise<T[]>((resolve, reject) => {
        if (waiting.length === 0) void release();
        waiting.push({
          sql: statement.sql,
          answer: () => void db.query(statement).then(resolve, reject),
        });
      }),
  };
  return { db: counted, rounds };
}

function roundsReading(
  rounds: readonly (readonly string[])[],
  text: string
): readonly number[] {
  return rounds.flatMap((round, index) =>
    round.filter((statement) => statement.includes(text)).map(() => index)
  );
}

describe('billingSummary, round trips', () => {
  // regression: billing-summary-asks-providers-one-at-a-time
  test('every provider link is read at once, alongside the stored subscription', async () => {
    const db = await dbs.open();
    await offerBilling(db, true);
    await linkCustomer(db, 'third', 'cus_third');
    const time = createHarnessClock({ startMs: NOW });
    const asked: string[] = [];
    const providers = createSubscriptionProviders({
      all: ['first', 'second', 'third'].map((name) =>
        stubProvider({
          provider: name,
          readLiveSubscription: async (customerId) => {
            asked.push(`${name}:${customerId}`);
            return null;
          },
        })
      ),
      checkout: 'first',
    });
    const counted = byRound(db);

    await ask({
      db: counted.db,
      providers,
      time,
      external: createExternalReads({
        now: time.clock.now,
        timers: time.timers,
      }),
      auth: ACCOUNT,
    });

    const subscriptions = roundsReading(
      counted.rounds,
      'FROM billing_subscriptions'
    );
    expect(subscriptions).toHaveLength(1);
    expect(
      roundsReading(counted.rounds, 'FROM auth_external_accounts')
    ).toHaveLength(1);
    expect(asked).toEqual(['third:cus_third']);
  });

  test.each([
    ['a subscriber', { linked: true, stored: 'active' }, 0],
    ['someone who never reached checkout', { linked: false }, 0],
    ['someone who left checkout without paying', { linked: true }, 1],
  ])(
    'payments are looked up only when the free trial depends on them: %s',
    async (_who, history, lookups) => {
      const { db, time, providers, external } = await seeded({
        reading: null,
        ...history,
      });
      const counted = byRound(db);
      await ask({ db: counted.db, providers, time, external, auth: ACCOUNT });
      expect(
        roundsReading(counted.rounds, 'FROM billing_payment_evidence')
      ).toHaveLength(lookups);
    }
  );
});

async function seedSharedStartupBilling() {
  const db = await dbs.open();
  await offerBilling(db, true);
  await linkCustomer(db, 'stub', 'cus_shared');
  await db.run(
    sql`INSERT INTO billing_subscriptions (id, account_id, provider, provider_subscription_id, price_key, status, current_period_end, cancel_at_period_end, credit_cents, confirmed_at)
      VALUES (${'stub:sub_shared'}, ${'acc_1'}, ${'stub'}, ${'sub_shared'}, ${'monthly'}, ${'active'}, ${'2999-01-01T00:00:00.000Z'}, ${0}, ${500}, ${'2026-12-01T00:00:00.000Z'})`
  );
  const time = createHarnessClock({ startMs: NOW });
  const providers = createSubscriptionProviders({
    all: [stubProvider({ readLiveSubscription: async () => null })],
    checkout: 'stub',
  });
  const counted = byRound(db);
  return {
    counted,
    deps: {
      db: withScopedRequestCache(counted.db),
      registry: queryRegistry([
        ownExternalAccounts,
        mySubscription,
        billingSummary,
      ]),
      runners: resultRunnerRegistry([billingSummaryRunner(() => providers)]),
      composed: {
        external: createExternalReads({
          now: time.clock.now,
          timers: time.timers,
        }),
        timers: time.timers,
      },
      auth: {
        ...ACCOUNT,
        deviceId: 'dev_1',
        now: () => new Date(time.clock.now()),
      },
      nextCheckpoint: () => 'cp_1',
    },
  };
}

test('startup batch shares billing_subscriptions and auth_external_accounts reads across queries', async () => {
  const { counted, deps } = await seedSharedStartupBilling();
  const [extRes, subRes, summaryRes] = await Promise.all([
    runQuery(deps, { name: 'ownExternalAccounts', params: {} }),
    runQuery(deps, { name: 'mySubscription', params: {} }),
    runQuery(deps, { name: 'billingSummary', params: {} }),
  ]);

  expect(
    roundsReading(counted.rounds, 'FROM billing_subscriptions')
  ).toHaveLength(1);
  expect(roundsReading(counted.rounds, 'auth_external_accounts')).toHaveLength(
    1
  );
  expect(extRes).toMatchObject({ status: 'ok' });
  expect(subRes).toMatchObject({
    status: 'ok',
    tables: {
      billing_subscriptions: [
        expect.objectContaining({
          id: 'stub:sub_shared',
          status: 'active',
          credit_cents: 500,
        }),
      ],
    },
  });
  expect(summaryRes).toMatchObject({
    status: 'ok',
    result: {
      value: {
        confirmedBy: 'materialized',
        subscription: expect.objectContaining({
          provider: 'stub',
          status: 'active',
          credit_cents: 500,
        }),
      },
    },
  });
});

// regression: payment-dispute-warning-never-shown
test('a subscriber with an open payment dispute is told about it, in the currency they pay', async () => {
  const args = { reading: LIVE, linked: true, stored: 'active' };
  const { db, time, providers, external } = await seeded(args);
  const disputedAt = '2026-12-01T10:00:00.000Z';
  await db.run(
    sql`UPDATE billing_subscriptions SET disputed_at = ${disputedAt}, currency = ${'eur'}, credit_cents = ${500}`
  );
  const result = await ask({ db, time, providers, external, auth: ACCOUNT });
  expect(result).toMatchObject({
    status: 'ok',
    result: {
      value: {
        subscription: {
          currency: 'eur',
          credit_cents: 500,
          disputed_at: disputedAt,
        },
      },
    },
  });
});
