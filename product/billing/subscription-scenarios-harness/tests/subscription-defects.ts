import type { KnownDefect } from '@platform/exploratory-testing-shared/exploratory-suite';
import type { Sql } from '@platform/sql-shared/sql';
import sql from '@platform/sql-shared/sql';
import type { HarnessBillingProvider } from '@product/test-world-harness/billing';
import type { Answer, SubscriptionServer } from '../src/subscription-server';
import {
  SUBSCRIPTION_TARGET,
  subscriptionTarget,
} from '../src/subscription-target';
import type { SubscriptionParts } from '../src/subscription-world';
import { ACCOUNTS } from '../src/subscription-world';

const { ann, ben } = ACCOUNTS;

const DONE: Answer = { kind: 'done', url: null, confirmed: true };

const UNAVAILABLE: Answer = { kind: 'refused', why: 'provider_unavailable' };

const damages = (damage: Sql<unknown>): SubscriptionParts => ({
  server: (inner, { db }) => {
    const after = async <T>(work: () => Promise<T>): Promise<T> => {
      const answer = await work();
      await db.run(damage);
      return answer;
    };
    return {
      ...inner,
      comeBack: (account, paid) => after(() => inner.comeBack(account, paid)),
      openBilling: (account) => after(() => inner.openBilling(account)),
      receive: (provider, init) => after(() => inner.receive(provider, init)),
      startCheckout: (account) => after(() => inner.startCheckout(account)),
      work: () => after(() => inner.work()),
    };
  },
});

const server = (
  change: (server: SubscriptionServer) => Partial<SubscriptionServer>
): SubscriptionParts => ({
  server: (inner) => ({ ...inner, ...change(inner) }),
});

const PAYING = [
  'startCheckout',
  'payCheckout',
  'periodEnds',
  'noticeArrives',
] as const;

const neverTakesAccessBack = server(({ grants }) => {
  const once = new Set<string>();
  return {
    grants: async (account) => {
      if (await grants(account)) once.add(account);
      return once.has(account);
    },
  };
});

const grantsBeforePayment = server(({ grants, startCheckout }) => {
  const started = new Set<string>();
  return {
    startCheckout: (account) => {
      started.add(account);
      return startCheckout(account);
    },
    grants: async (account) => started.has(account) || (await grants(account)),
  };
});

const endsAccessWithoutGrace = server(({ grants, shows }) => ({
  grants: async (account) =>
    (await grants(account)) && (await shows(account))?.status !== 'ended',
}));

const linksTheOtherPerson = damages(
  sql`UPDATE auth_external_accounts SET user_id = ${ben} WHERE user_id = ${ann}`
);

const addsToTheCredit = damages(
  sql`UPDATE billing_subscriptions SET credit_cents = COALESCE(credit_cents, 0) + 1`
);

const keepsTwiceTheAmount = damages(
  sql`UPDATE billing_payment_evidence SET amount_minor = amount_minor * 2`
);

async function customerAt(
  { stripe }: HarnessBillingProvider,
  account: string
): Promise<string | undefined> {
  const { data } = await stripe.customers.list({ limit: 100 });
  return data.find(({ metadata }) => metadata['accountId'] === account)?.id;
}

async function firstPriceAt({
  stripe,
}: HarnessBillingProvider): Promise<string> {
  const { data } = await stripe.prices.list({
    lookup_keys: ['subscription_monthly'],
  });
  return data[0]?.id ?? '';
}

const startsTheSubscriptionTwice: SubscriptionParts = {
  server: (inner, { nodes }) => ({
    ...inner,
    comeBack: async (account, paid) => {
      const answer = await inner.comeBack(account, paid);
      const node = nodes.get(paid.provider);
      const customer =
        node === undefined ? undefined : await customerAt(node, account);
      if (answer.kind !== 'done' || node === undefined || !customer)
        return answer;
      await node.stripe.subscriptions.create({
        customer,
        items: [{ price: await firstPriceAt(node) }],
        metadata: { accountId: account },
        trial_period_days: 7,
      });
      return answer;
    },
  }),
};

const opensASecondCheckout: SubscriptionParts = {
  server: (inner, { nodes }) => ({
    ...inner,
    startCheckout: async (account) => {
      const answer = await inner.startCheckout(account);
      const node = nodes.checkout();
      const customer = await customerAt(node, account);
      if (answer.kind !== 'done' || !customer) return answer;
      await node.stripe.checkout.sessions.create({
        mode: 'subscription',
        customer,
        client_reference_id: account,
        line_items: [{ price: await firstPriceAt(node), quantity: 1 }],
        success_url: 'https://app.test/more/billing',
      });
      return answer;
    },
  }),
};

const readsNothingWhenBillingOpens = server(() => ({
  openBilling: () => Promise.resolve(DONE),
}));

const acceptsNoticesUnread = server(() => ({
  receive: () => Promise.resolve(200),
}));

const damagesOnRepeat = (damage: Sql<unknown>): SubscriptionParts => ({
  server: (inner, { db }) => {
    const seen = new Set<unknown>();
    return {
      ...inner,
      receive: async (provider, init) => {
        const status = await inner.receive(provider, init);
        if (seen.has(init.body)) await db.run(damage);
        seen.add(init.body);
        return status;
      },
    };
  },
});

const countsARepeatedNoticeAgain = damagesOnRepeat(
  sql`UPDATE billing_subscriptions SET status = 'delinquent'`
);

const losesPaymentsOnRepeat = damagesOnRepeat(
  sql`UPDATE billing_payment_evidence SET deleted_at = updated_at`
);

const forgetsRefundsOnRepeat = damagesOnRepeat(
  sql`UPDATE billing_payment_evidence SET refunded_minor = 0`
);

const callsAnOutageASuccess = server(({ openBilling }) => ({
  openBilling: async (account) => {
    const answer = await openBilling(account);
    return answer.kind === 'refused' ? DONE : answer;
  },
}));

const missesWhatIsNotToldAtOnce = server(({ receive }) => ({
  openBilling: () => Promise.resolve(UNAVAILABLE),
  comeBack: () => Promise.resolve(UNAVAILABLE),
  work: () => Promise.resolve(),
  receive: async (provider, init) =>
    /"type":"customer.subscription.(created|deleted)"/.test(String(init.body))
      ? await receive(provider, init)
      : 503,
}));

const showsNoSubscription = server(() => ({
  shows: () => Promise.resolve(null),
}));

const letsPeopleSubscribeOnce = server(({ shows, startCheckout }) => ({
  startCheckout: async (account) =>
    (await shows(account)) === null
      ? await startCheckout(account)
      : { kind: 'refused', why: 'has_subscription' },
}));

type Control = readonly [name: string, claim: string, parts: SubscriptionParts];

const defects = (...controls: readonly Control[]): readonly KnownDefect[] =>
  controls.map(([name, claim, parts]) => ({
    name,
    breaks: `subscription.${claim}`,
    faulty: subscriptionTarget(`services/subscription with ${name}`, parts),
    correct: SUBSCRIPTION_TARGET,
  }));

export const ACCESS_DEFECTS = defects(
  [
    'access from the start of a checkout',
    'only-paid-time-gives-access',
    grantsBeforePayment,
  ],
  [
    'access that ends without grace',
    'known-paid-time-is-kept',
    endsAccessWithoutGrace,
  ],
  [
    'access that outlives a refund',
    'refund-ends-access-at-once',
    { ...neverTakesAccessBack, actions: [...PAYING, 'refund'] },
  ],
  [
    'a customer linked to the other person',
    'stays-with-its-person',
    linksTheOtherPerson,
  ]
);

export const MONEY_DEFECTS = defects(
  [
    'a return from checkout that starts the subscription again',
    'nobody-pays-twice',
    startsTheSubscriptionTwice,
  ],
  [
    'a second checkout beside the first',
    'one-checkout-at-a-time',
    opensASecondCheckout,
  ],
  [
    'credit that grows by a cent',
    'credit-is-the-providers-credit',
    { ...addsToTheCredit, actions: [...PAYING, 'refreshSubscription'] },
  ],
  [
    'payments kept at twice their amount',
    'payments-are-kept-as-paid',
    keepsTwiceTheAmount,
  ]
);

export const NEWS_DEFECTS = defects(
  [
    'opening billing without asking the provider',
    'opening-billing-brings-the-newest-state',
    {
      ...readsNothingWhenBillingOpens,
      actions: [...PAYING, 'refreshSubscription'],
    },
  ],
  [
    'notices that are accepted unread',
    'accepted-notice-is-applied',
    acceptsNoticesUnread,
  ],
  [
    'a repeated notice that counts as a failed payment',
    'repeated-notice-changes-nothing',
    { ...countsARepeatedNoticeAgain, actions: [...PAYING, 'noticeRepeats'] },
  ],
  [
    'a repeated notice that loses the payments',
    'repeated-notice-changes-nothing',
    { ...losesPaymentsOnRepeat, actions: [...PAYING, 'noticeRepeats'] },
  ],
  [
    'a repeated notice that forgets a refund',
    'repeated-notice-changes-nothing',
    {
      ...forgetsRefundsOnRepeat,
      actions: [...PAYING, 'refund', 'daysPass', 'noticeRepeats'],
    },
  ],
  [
    'an outage that is called a success',
    'unreachable-provider-is-told',
    {
      ...callsAnOutageASuccess,
      actions: ['startCheckout', 'refreshSubscription', 'providerUnreachable'],
    },
  ]
);

export const RECOVERY_DEFECTS = defects(
  [
    'a server that hears only of beginnings and endings',
    'newest-provider-state-wins',
    missesWhatIsNotToldAtOnce,
  ],
  ['access that never ends', 'access-follows-payment', neverTakesAccessBack],
  [
    'subscription offer that show no subscription',
    'shown-agrees-with-granted',
    showsNoSubscription,
  ],
  [
    'a checkout that opens once per person',
    'everyone-can-subscribe-again',
    letsPeopleSubscribeOnce,
  ]
);

export const SUBSCRIPTION_DEFECTS = [
  ...ACCESS_DEFECTS,
  ...MONEY_DEFECTS,
  ...NEWS_DEFECTS,
  ...RECOVERY_DEFECTS,
];
