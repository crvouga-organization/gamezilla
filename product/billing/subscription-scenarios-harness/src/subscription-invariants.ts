import { BrokenContract } from '@platform/deterministic-scenario-shared/broken-contract';
import type { SystemInvariant } from '@platform/deterministic-scenario-shared/system-definition';
import type { AccessRule } from './subscription-judge';
import type { SubscriptionWorld } from './subscription-world';

type Declared = Pick<
  SystemInvariant<SubscriptionWorld>,
  'id' | 'contract' | 'severity' | 'basis' | 'scope' | 'evidence'
>;

const SPECS = 'product/billing/specs';

const COMMON = {
  domain: 'persistence',
  guarantee: 'safety',
  needs: ['virtualTime'],
  trust: 'proven',
} as const;

function judged(
  rule: AccessRule,
  declared: Declared
): SystemInvariant<SubscriptionWorld> {
  return {
    ...COMMON,
    ...declared,
    timing: 'step',
    check: ({ surface }) => {
      const evidence = surface.facts.broken.get(rule);
      if (evidence !== undefined)
        throw new BrokenContract(declared.contract, evidence);
    },
  };
}

function recovered(
  rule: AccessRule,
  declared: Declared
): SystemInvariant<SubscriptionWorld> {
  return {
    ...judged(rule, declared),
    domain: 'recovery',
    guarantee: 'recovery',
    timing: 'settled',
  };
}

const ACCESS: readonly SystemInvariant<SubscriptionWorld>[] = [
  judged('only-paid-time', {
    id: 'subscription.only-paid-time-gives-access',
    contract:
      'A person has a subscription entitlement only during a period they paid for or their free trial, and for seven days after it.',
    scope: 'every person after every step',
    severity: 'critical',
    evidence: 'the person and how long ago their last paid time ended',
    basis: `${SPECS}/grace-ends.feature`,
  }),
  judged('known-paid-time', {
    id: 'subscription.known-paid-time-is-kept',
    contract:
      'Once the server knows a paid period, the person keeps access until seven days after it, whatever else is started, repeated or fails.',
    scope:
      'every subscription the server knew and the provider still counts as paid; a period that changing billing intervals replaced counts until the new period end',
    severity: 'critical',
    evidence: 'the person and the paid subscription',
    basis: `${SPECS}/unreachable-payment-provider.feature; ${SPECS}/grace-ends.feature`,
  }),
  judged('refund-ends-access', {
    id: 'subscription.refund-ends-access-at-once',
    contract:
      'As soon as the server hears of a refund, the refunded subscription gives no access, not even grace.',
    scope: 'every person whose refund the server was told about',
    severity: 'high',
    evidence: 'the person and the refunded subscription',
    basis: `${SPECS}/refunds.feature`,
  }),
  judged('stays-with-its-person', {
    id: 'subscription.stays-with-its-person',
    contract:
      'A subscription and its customer at the provider belong to the person who paid, never to another account.',
    scope: 'every kept subscription and every linked customer',
    severity: 'critical',
    evidence: 'the subscription or customer and the two accounts',
    basis: `${SPECS}/billing-access-per-person.feature`,
  }),
];

const MONEY: readonly SystemInvariant<SubscriptionWorld>[] = [
  judged('one-live-subscription', {
    id: 'subscription.nobody-pays-twice',
    contract:
      'Nobody has two live subscriptions at once, at one payment provider or at two.',
    scope: 'every person at every provider after every step',
    severity: 'critical',
    evidence: 'the person and the second subscription',
    basis: `${SPECS}/ubiquitous-language.yml`,
  }),
  judged('one-checkout', {
    id: 'subscription.one-checkout-at-a-time',
    contract:
      'Subscribing again continues the open checkout, and nobody gets a checkout while a subscription is live.',
    scope:
      'every checkout that starts without trouble, at every customer the person was sent to',
    severity: 'critical',
    evidence: 'the person and their open checkouts',
    basis: `${SPECS}/subscribe.feature`,
  }),
  judged('credit-matches', {
    id: 'subscription.credit-is-the-providers-credit',
    contract:
      'After billing was opened, the kept subscription credit is exactly the credit at the provider: none is lost and none appears twice.',
    scope:
      'every subscription in reach when billing was opened without trouble',
    severity: 'high',
    evidence: 'the credit at the provider and the kept credit',
    basis: `${SPECS}/subscription-credit.feature`,
  }),
  judged('payments-match', {
    id: 'subscription.payments-are-kept-as-paid',
    contract:
      'Every kept payment is one the provider took from that person, with its amount and never more refunded than was.',
    scope: 'every kept payment after every step',
    severity: 'high',
    evidence: 'the kept payment and the charge',
    basis: `${SPECS}/deleted-account-payments.feature`,
  }),
];

const NEWS: readonly SystemInvariant<SubscriptionWorld>[] = [
  judged('opening-billing', {
    id: 'subscription.opening-billing-brings-the-newest-state',
    contract:
      'When opening billing succeeds, what is kept of the subscriptions in reach is what the provider says now.',
    scope: 'every time billing is opened without trouble',
    severity: 'high',
    evidence: 'the state at the provider and the kept state',
    basis: `${SPECS}/unreachable-payment-provider.feature`,
  }),
  judged('handled-notice', {
    id: 'subscription.accepted-notice-is-applied',
    contract:
      'When the server accepts a notice, what is kept of that subscription is what the provider says now, also when the notice is late or out of order. Only a notice that a stop of the server cut short before may take longer.',
    scope:
      'every notice about a linked customer that is accepted for the first time and was not cut short before',
    severity: 'high',
    evidence: 'the state at the provider and the kept state',
    basis: `${SPECS}/subscription-renewal.feature`,
  }),
  judged('repeated-notice', {
    id: 'subscription.repeated-notice-changes-nothing',
    contract:
      'A notice that comes again changes nothing by itself: subscriptions and payments stay as they were, or become what the provider says now because accepted notices were still waiting.',
    scope: 'every repeated notice',
    severity: 'high',
    evidence:
      'what changed with the repeated notice, and the state at the provider',
    basis:
      'product/billing/subscription-scenarios-harness/tests/provider-outcomes.test.ts',
  }),
  judged('trouble-is-told', {
    id: 'subscription.unreachable-provider-is-told',
    contract:
      'While no payment provider of a person can be reached, nothing claims that a checkout, a payment or a subscription was confirmed.',
    scope: 'every request made while the provider cannot be reached',
    severity: 'high',
    evidence: 'the request and the person',
    basis:
      'product/billing/subscription-scenarios-harness/tests/provider-outcomes.test.ts',
  }),
];

const AFTERWARDS: readonly SystemInvariant<SubscriptionWorld>[] = [
  recovered('newest-state', {
    id: 'subscription.newest-provider-state-wins',
    contract:
      'Once providers and server can talk again, what is kept of every live subscription is its newest state at the provider, whatever was lost, late, repeated or out of order.',
    scope: 'every live subscription after recovery',
    severity: 'critical',
    evidence: 'the state at the provider and the kept state',
    basis: `${SPECS}/unreachable-payment-provider.feature`,
  }),
  recovered('access-follows-payment', {
    id: 'subscription.access-follows-payment',
    contract:
      'After recovery a person has a subscription entitlement exactly when they paid for the current time, its grace included.',
    scope: 'every person after recovery',
    severity: 'critical',
    evidence: 'the person, their access and whether they paid',
    basis: `${SPECS}/subscription-cancellation.feature`,
  }),
  recovered('shown-agrees', {
    id: 'subscription.shown-agrees-with-granted',
    contract:
      'After recovery the subscription offer shows subscription entitlement exactly when the server grants it.',
    scope: 'every person after recovery',
    severity: 'high',
    evidence: 'what is shown and what is granted',
    basis: `${SPECS}/subscription-offer.feature`,
  }),
  recovered('subscribes-again', {
    id: 'subscription.everyone-can-subscribe-again',
    contract:
      'After recovery a person without access can subscribe, pay once and has access.',
    scope: 'every person without a subscription entitlement after recovery',
    severity: 'critical',
    evidence: 'the person and the answer they got',
    basis: `${SPECS}/subscription-cancellation.feature`,
  }),
];

export const SUBSCRIPTION_INVARIANTS = [
  ...ACCESS,
  ...MONEY,
  ...NEWS,
  ...AFTERWARDS,
];
