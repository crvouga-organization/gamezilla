import type { ProviderSubscription } from './provider-record';
import { isLive, placeOf } from './provider-record';
import type { Notice } from './provider-trouble';
import type {
  KeptPayment,
  KeptSubscription,
  Look,
} from './subscription-record';
import {
  GRACE_MS,
  hasSubscriptionEntitlement,
  paidUntilMs,
} from './subscription-record';
import type { Answer } from './subscription-server';

export type AccessRule =
  | 'only-paid-time'
  | 'known-paid-time'
  | 'opening-billing'
  | 'handled-notice'
  | 'refund-ends-access'
  | 'repeated-notice'
  | 'one-live-subscription'
  | 'one-checkout'
  | 'stays-with-its-person'
  | 'credit-matches'
  | 'payments-match'
  | 'trouble-is-told'
  | 'newest-state'
  | 'access-follows-payment'
  | 'shown-agrees'
  | 'subscribes-again';

export type Deed =
  | {
      readonly kind: 'opened-billing' | 'came-back';
      readonly account: string;
      readonly answer: Answer;
      readonly unreachable: boolean;
    }
  | {
      readonly kind: 'started-checkout';
      readonly account: string;
      readonly answer: Answer;
      readonly openPages: number;
      readonly unreachable: boolean;
    }
  | {
      readonly kind: 'notice';
      readonly notice: Notice;
      readonly handled: boolean;
      readonly repeated: boolean;
      readonly cutShort: boolean;
    }
  | { readonly kind: 'at-provider' };

export type Facts = {
  readonly refunded: Set<string>;
  readonly told: Set<string>;
  readonly paidUntil: Map<
    string,
    { readonly account: string; readonly untilMs: number }
  >;
  readonly broken: Map<AccessRule, string>;
};

export type Turn = {
  readonly before: Look;
  readonly after: Look;
  readonly deeds: readonly Deed[];
  readonly disturbed: boolean;
  readonly facts: Facts;
};

type Judge = (turn: Turn) => string | null;

function aloneIn({ deeds, disturbed }: Turn): Deed | null {
  return deeds.length === 1 && !disturbed ? (deeds[0] ?? null) : null;
}

function ownOf(look: Look, account: string): readonly ProviderSubscription[] {
  return look.truth.subscriptions.filter((one) => one.account === account);
}

export function deservesAccess(
  look: Look,
  account: string,
  { refunded }: Pick<Facts, 'refunded'>
): boolean {
  return ownOf(look, account).some((one) =>
    hasSubscriptionEntitlement(one, { atMs: look.atMs, refunded })
  );
}

function keptOf(
  { kept }: Look,
  { provider, id }: ProviderSubscription
): KeptSubscription | undefined {
  return kept.find((one) => one.provider === provider && one.id === id);
}

export function differenceAt(
  look: Look,
  subscription: ProviderSubscription,
  { refunded }: Facts
): string | null {
  const kept = keptOf(look, subscription);
  const { id, standing, priceKey, endsAtPeriodEnd } = subscription;
  if (kept === undefined) return `${id} is ${standing}, but nothing is kept`;
  const until = paidUntilMs(subscription, refunded);
  const expected = {
    standing,
    priceKey,
    until: standing === 'incomplete' ? subscription.periodEndMs : until,
    endsAtPeriodEnd: standing !== 'ended' && endsAtPeriodEnd,
  };
  const found = {
    standing: kept.standing,
    priceKey: kept.priceKey,
    until: refunded.has(placeOf(subscription)) ? until : kept.periodEndMs,
    endsAtPeriodEnd: kept.endsAtPeriodEnd,
  };
  return JSON.stringify(expected) === JSON.stringify(found)
    ? null
    : `${id}: provider ${JSON.stringify(expected)}, kept ${JSON.stringify(found)}`;
}

const onlyPaidTime: Judge = ({ after, facts }) => {
  for (const account of after.granted) {
    const best = [...facts.paidUntil.values()]
      .filter((one) => one.account === account)
      .reduce((most, { untilMs }) => Math.max(most, untilMs), 0);
    if (after.atMs > best + GRACE_MS)
      return `${account} has access ${String(after.atMs - best)} ms after the last paid time`;
  }
  return null;
};

function knownPaidUntilMs(
  look: Look,
  subscription: ProviderSubscription,
  { refunded }: Facts
): number | null {
  const known = keptOf(look, subscription);
  const then = look.truth.subscriptions.find(
    (one) => placeOf(one) === placeOf(subscription)
  );
  if (known === undefined || known.standing === 'incomplete') return null;
  const paidMs = then === undefined ? null : paidUntilMs(then, refunded);
  return paidMs === null || known.periodEndMs === null
    ? null
    : Math.min(known.periodEndMs, paidMs);
}

const knownPaidTime: Judge = ({ before, after, facts }) => {
  const { refunded } = facts;
  for (const subscription of after.truth.subscriptions) {
    const { account } = subscription;
    if (after.granted.has(account)) continue;
    if (
      !hasSubscriptionEntitlement(subscription, { atMs: after.atMs, refunded })
    )
      continue;
    const untilMs = knownPaidUntilMs(before, subscription, facts);
    if (untilMs !== null && after.atMs <= untilMs + GRACE_MS)
      return `${account} paid ${subscription.id} and the server knew, but has no access`;
  }
  return null;
};

export function isLinked(
  { links }: Look,
  { provider, customer }: ProviderSubscription
): boolean {
  return links.some(
    (link) => link.provider === provider && link.customer === customer
  );
}

function reachable(
  look: Look,
  account: string,
  facts: Facts
): readonly ProviderSubscription[] {
  const { refunded } = facts;
  return ownOf(look, account).filter(
    (one) =>
      isLinked(look, one) &&
      (isLive(one) ||
        hasSubscriptionEntitlement(one, { atMs: look.atMs, refunded }))
  );
}

function firstDifference(
  look: Look,
  subscriptions: readonly ProviderSubscription[],
  facts: Facts
): string | null {
  for (const subscription of subscriptions) {
    const difference = differenceAt(look, subscription, facts);
    if (difference !== null) return difference;
  }
  return null;
}

const openingBilling: Judge = (turn) => {
  const deed = aloneIn(turn);
  if (deed?.kind !== 'opened-billing' || deed.answer.kind !== 'done')
    return null;
  const { after, facts } = turn;
  return firstDifference(after, reachable(after, deed.account, facts), facts);
};

function isApplied(
  deed: Deed | null
): deed is Extract<Deed, { kind: 'notice' }> {
  return (
    deed?.kind === 'notice' && deed.handled && !deed.repeated && !deed.cutShort
  );
}

function isAbout(
  { provider, about }: Notice,
  one: ProviderSubscription
): boolean {
  return one.provider === provider && one.id === about;
}

const handledNotice: Judge = (turn) => {
  const deed = aloneIn(turn);
  if (!isApplied(deed)) return null;
  const { after, before, facts } = turn;
  const about = after.truth.subscriptions.filter(
    (one) => isAbout(deed.notice, one) && isLinked(before, one)
  );
  return firstDifference(after, about, facts);
};

function isGivenByAnother(
  { atMs, kept }: Look,
  account: string,
  { told }: Facts
): boolean {
  return kept.some(
    (one) =>
      one.account === account &&
      !told.has(placeOf(one)) &&
      (one.standing === 'active' ||
        one.standing === 'trialing' ||
        atMs <= (one.periodEndMs ?? 0) + GRACE_MS)
  );
}

const refundEndsAccess: Judge = ({ after, facts }) => {
  for (const id of facts.told) {
    const account = facts.paidUntil.get(id)?.account;
    if (account === undefined || !after.granted.has(account)) continue;
    if (isGivenByAnother(after, account, facts)) continue;
    if (!deservesAccess(after, account, { refunded: facts.told }))
      return `${account} keeps access although ${id} was refunded`;
  }
  return null;
};

function meaning(one: KeptSubscription | undefined): string {
  return JSON.stringify(one ?? null);
}

function paymentIn(
  { payments }: Look,
  { provider, id }: KeptPayment
): KeptPayment | undefined {
  return payments.find((one) => one.provider === provider && one.id === id);
}

function isAsAtProvider({ truth }: Look, payment: KeptPayment): boolean {
  return truth.charges.some(
    ({ provider, id, amount, refunded }) =>
      provider === payment.provider &&
      id === payment.id &&
      amount === payment.amount &&
      refunded === payment.refunded
  );
}

function changedPayment({ before, after }: Turn): string | null {
  const lost = before.payments.find((one) => !paymentIn(after, one));
  if (lost !== undefined) return `a repeated notice lost payment ${lost.id}`;
  const wrong = after.payments.find(
    (one) =>
      JSON.stringify(paymentIn(before, one)) !== JSON.stringify(one) &&
      !isAsAtProvider(after, one)
  );
  return wrong === undefined
    ? null
    : `a repeated notice changed a payment to ${JSON.stringify(wrong)}`;
}

const repeatedNotice: Judge = (turn) => {
  const deed = aloneIn(turn);
  if (deed?.kind !== 'notice' || !deed.repeated) return null;
  const { before, after, facts } = turn;
  for (const subscription of after.truth.subscriptions) {
    const then = meaning(keptOf(before, subscription));
    if (then === meaning(keptOf(after, subscription))) continue;
    if (differenceAt(after, subscription, facts) !== null)
      return `a repeated notice changed ${subscription.id} from ${then}`;
  }
  return changedPayment(turn);
};

const oneLiveSubscription: Judge = ({ after }) => {
  const seen = new Set<string>();
  for (const subscription of after.truth.subscriptions) {
    if (!isLive(subscription)) continue;
    if (seen.has(subscription.account))
      return `${subscription.account} pays for a second subscription, ${subscription.id}`;
    seen.add(subscription.account);
  }
  return null;
};

const oneCheckout: Judge = (turn) => {
  const deed = aloneIn(turn);
  if (deed?.kind !== 'started-checkout' || deed.answer.kind !== 'done')
    return null;
  const { before } = turn;
  if (ownOf(before, deed.account).some(isLive))
    return `${deed.account} got a checkout while a subscription is live`;
  return deed.openPages === 1
    ? null
    : `${deed.account} has ${String(deed.openPages)} open checkouts`;
};

const staysWithItsPerson: Judge = ({ after }) => {
  for (const { provider, customer, account } of after.links) {
    const owner = after.truth.customers.get(`${provider} ${customer}`);
    if (owner !== undefined && owner !== account)
      return `${customer} pays for ${owner}, but is linked to ${account}`;
  }
  for (const subscription of after.truth.subscriptions) {
    const kept = keptOf(after, subscription);
    if (kept !== undefined && kept.account !== subscription.account)
      return `${subscription.id} belongs to ${subscription.account}, kept for ${kept.account}`;
  }
  return null;
};

const creditMatches: Judge = (turn) => {
  const deed = aloneIn(turn);
  if (deed?.kind !== 'opened-billing' || deed.answer.kind !== 'done')
    return null;
  const { after, facts } = turn;
  for (const one of reachable(after, deed.account, facts)) {
    const credit = after.truth.credits.get(`${one.provider} ${one.customer}`);
    const kept = keptOf(after, one)?.credit;
    if (kept !== undefined && kept !== credit)
      return `${one.id}: ${String(credit)} credit at the provider, ${String(kept)} kept`;
  }
  return null;
};

const paymentsMatch: Judge = ({ after }) => {
  const { charges, customers } = after.truth;
  for (const payment of after.payments) {
    const charge = charges.find(
      ({ provider, id }) => provider === payment.provider && id === payment.id
    );
    if (charge === undefined) return `${payment.id} was never paid`;
    const owner = customers.get(`${charge.provider} ${charge.customer}`);
    if (
      charge.amount !== payment.amount ||
      payment.refunded > charge.refunded ||
      owner !== payment.account
    )
      return `${payment.id}: ${JSON.stringify(charge)} kept as ${JSON.stringify(payment)}`;
  }
  return null;
};

const troubleIsTold: Judge = ({ deeds }) => {
  for (const deed of deeds) {
    if (deed.kind === 'at-provider' || deed.kind === 'notice') continue;
    if (deed.unreachable && deed.answer.kind === 'done')
      return `${deed.kind} succeeded for ${deed.account} without any provider`;
  }
  return null;
};

const JUDGES: readonly (readonly [AccessRule, Judge])[] = [
  ['only-paid-time', onlyPaidTime],
  ['known-paid-time', knownPaidTime],
  ['opening-billing', openingBilling],
  ['handled-notice', handledNotice],
  ['refund-ends-access', refundEndsAccess],
  ['repeated-notice', repeatedNotice],
  ['one-live-subscription', oneLiveSubscription],
  ['one-checkout', oneCheckout],
  ['stays-with-its-person', staysWithItsPerson],
  ['credit-matches', creditMatches],
  ['payments-match', paymentsMatch],
  ['trouble-is-told', troubleIsTold],
];

export function report(
  { broken }: Facts,
  rule: AccessRule,
  evidence: string
): void {
  if (!broken.has(rule)) broken.set(rule, evidence);
}

function rememberTold(turn: Turn): void {
  const { before, facts } = turn;
  const deed = aloneIn(turn);
  if (deed === null) return;
  const refunded = before.truth.subscriptions.filter((one) =>
    facts.refunded.has(placeOf(one))
  );
  for (const one of refunded) {
    const told =
      (deed.kind === 'opened-billing' &&
        deed.answer.kind === 'done' &&
        deed.account === one.account) ||
      (isApplied(deed) && isAbout(deed.notice, one));
    if (told) facts.told.add(placeOf(one));
  }
}

export function judge(turn: Turn): void {
  rememberTold(turn);
  for (const [rule, broken] of JUDGES) {
    const evidence = broken(turn);
    if (evidence !== null) report(turn.facts, rule, evidence);
  }
}
