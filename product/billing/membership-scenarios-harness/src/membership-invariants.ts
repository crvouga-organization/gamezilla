import { BrokenContract } from '@platform/deterministic-scenario-shared/broken-contract';
import type { SystemInvariant } from '@platform/deterministic-scenario-shared/system-definition';
import type { MembershipRule } from './membership-judge';
import type { MembershipWorld } from './membership-world';

type Declared = Pick<
  SystemInvariant<MembershipWorld>,
  'id' | 'contract' | 'severity' | 'basis' | 'scope' | 'evidence'
> & { readonly trust?: 'proven' | 'provisional' };

const SPECS = 'product/billing/specs';

const COMMON = {
  domain: 'persistence',
  guarantee: 'safety',
  needs: ['virtualTime'],
  trust: 'proven',
} as const;

function judged(
  rule: MembershipRule,
  declared: Declared
): SystemInvariant<MembershipWorld> {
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
  rule: MembershipRule,
  declared: Declared
): SystemInvariant<MembershipWorld> {
  return {
    ...judged(rule, declared),
    domain: 'recovery',
    guarantee: 'recovery',
    timing: 'settled',
  };
}

const ACCESS: readonly SystemInvariant<MembershipWorld>[] = [
  judged('only-paid-time', {
    id: 'membership.only-paid-time-gives-access',
    contract:
      'A person has paid access only during a period they paid for or their free trial, and for seven days after it.',
    scope: 'every person after every step',
    severity: 'critical',
    evidence: 'the person and how long ago their last paid time ended',
    basis: `${SPECS}/grace-ends.feature`,
  }),
  judged('known-paid-time', {
    id: 'membership.known-paid-time-is-kept',
    contract:
      'Once the server knows a paid period, the person keeps access until seven days after it, whatever else is started, repeated or fails.',
    scope:
      'every membership the server knew and the provider still counts as paid; a period that switching plans replaced counts until the new period end',
    severity: 'critical',
    evidence: 'the person and the paid membership',
    basis: `${SPECS}/unreachable-payment-provider.feature; ${SPECS}/grace-ends.feature`,
  }),
  judged('refund-ends-access', {
    id: 'membership.refund-ends-access-at-once',
    contract:
      'As soon as the server hears of a refund, the refunded membership gives no access, not even grace.',
    scope: 'every person whose refund the server was told about',
    severity: 'high',
    evidence: 'the person and the refunded membership',
    basis: `${SPECS}/refunds.feature`,
  }),
  judged('stays-with-its-person', {
    id: 'membership.stays-with-its-person',
    contract:
      'A membership and its customer at the provider belong to the person who paid, never to another account.',
    scope: 'every kept membership and every linked customer',
    severity: 'critical',
    evidence: 'the membership or customer and the two accounts',
    basis: `${SPECS}/billing-access-per-person.feature`,
  }),
];

const MONEY: readonly SystemInvariant<MembershipWorld>[] = [
  judged('one-live-membership', {
    id: 'membership.nobody-pays-twice',
    contract:
      'Nobody has two live memberships at once, at one payment provider or at two.',
    scope: 'every person at every provider after every step',
    severity: 'critical',
    evidence: 'the person and the second membership',
    basis: `${SPECS}/ubiquitous-language.yml`,
  }),
  judged('one-checkout', {
    id: 'membership.one-checkout-at-a-time',
    contract:
      'Subscribing again continues the open checkout, and nobody gets a checkout while a membership is live.',
    scope:
      'every checkout that starts without trouble, at every customer the person was sent to',
    severity: 'critical',
    evidence: 'the person and their open checkouts',
    basis: `${SPECS}/subscribe.feature`,
  }),
  judged('credit-matches', {
    id: 'membership.credit-is-the-providers-credit',
    contract:
      'After billing was opened, the kept Plus credit is exactly the credit at the provider: none is lost and none appears twice.',
    scope: 'every membership in reach when billing was opened without trouble',
    severity: 'high',
    evidence: 'the credit at the provider and the kept credit',
    basis: `${SPECS}/plus-credit.feature`,
  }),
  judged('payments-match', {
    id: 'membership.payments-are-kept-as-paid',
    contract:
      'Every kept payment is one the provider took from that person, with its amount and never more refunded than was.',
    scope: 'every kept payment after every step',
    severity: 'high',
    evidence: 'the kept payment and the charge',
    basis: `${SPECS}/deleted-account-payments.feature`,
  }),
];

const NEWS: readonly SystemInvariant<MembershipWorld>[] = [
  judged('opening-billing', {
    id: 'membership.opening-billing-brings-the-newest-state',
    contract:
      'When opening billing succeeds, what is kept of the memberships in reach is what the provider says now.',
    scope: 'every time billing is opened without trouble',
    severity: 'high',
    evidence: 'the state at the provider and the kept state',
    basis: `${SPECS}/unreachable-payment-provider.feature`,
  }),
  judged('handled-notice', {
    id: 'membership.accepted-notice-is-applied',
    contract:
      'When the server accepts a notice, what is kept of that membership is what the provider says now, also when the notice is late or out of order. Only a notice that a stop of the server cut short before may take longer.',
    scope:
      'every notice about a linked customer that is accepted for the first time and was not cut short before',
    severity: 'high',
    evidence: 'the state at the provider and the kept state',
    basis: `${SPECS}/membership-renewal.feature`,
  }),
  judged('repeated-notice', {
    id: 'membership.repeated-notice-changes-nothing',
    contract:
      'A notice that comes again changes nothing by itself: memberships and payments stay as they were, or become what the provider says now because accepted notices were still waiting.',
    scope: 'every repeated notice',
    severity: 'high',
    evidence:
      'what changed with the repeated notice, and the state at the provider',
    basis: 'platform/sync-engine/sync-engine-server/src/external-events.ts',
    trust: 'provisional',
  }),
  judged('trouble-is-told', {
    id: 'membership.unreachable-provider-is-told',
    contract:
      'While no payment provider of a person can be reached, nothing claims that a checkout, a payment or a membership was confirmed.',
    scope: 'every request made while the provider cannot be reached',
    severity: 'high',
    evidence: 'the request and the person',
    basis: 'product/billing/billing-shared/src/billing-operations.ts',
    trust: 'provisional',
  }),
];

const AFTERWARDS: readonly SystemInvariant<MembershipWorld>[] = [
  recovered('newest-state', {
    id: 'membership.newest-provider-state-wins',
    contract:
      'Once providers and server can talk again, what is kept of every live membership is its newest state at the provider, whatever was lost, late, repeated or out of order.',
    scope: 'every live membership after recovery',
    severity: 'critical',
    evidence: 'the state at the provider and the kept state',
    basis: `${SPECS}/unreachable-payment-provider.feature`,
  }),
  recovered('access-follows-payment', {
    id: 'membership.access-follows-payment',
    contract:
      'After recovery a person has paid access exactly when they paid for the current time, its grace included.',
    scope: 'every person after recovery',
    severity: 'critical',
    evidence: 'the person, their access and whether they paid',
    basis: `${SPECS}/membership-cancellation.feature`,
  }),
  recovered('shown-agrees', {
    id: 'membership.shown-agrees-with-granted',
    contract:
      'After recovery the billing plans show paid access exactly when the server grants it.',
    scope: 'every person after recovery',
    severity: 'high',
    evidence: 'what is shown and what is granted',
    basis: `${SPECS}/billing-plans.feature`,
  }),
  recovered('subscribes-again', {
    id: 'membership.everyone-can-subscribe-again',
    contract:
      'After recovery a person without access can subscribe, pay once and has access.',
    scope: 'every person without paid access after recovery',
    severity: 'critical',
    evidence: 'the person and the answer they got',
    basis: `${SPECS}/membership-cancellation.feature`,
  }),
];

export const MEMBERSHIP_INVARIANTS = [
  ...ACCESS,
  ...MONEY,
  ...NEWS,
  ...AFTERWARDS,
];
