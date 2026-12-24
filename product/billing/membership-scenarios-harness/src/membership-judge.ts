import type { KeptMembership, KeptPayment, Look } from './membership-record';
import { GRACE_MS, hasPaidAccess, paidUntilMs } from './membership-record';
import type { Answer } from './membership-server';
import type { ProviderMembership } from './provider-record';
import { isLive, placeOf } from './provider-record';
import type { Notice } from './provider-trouble';

export type MembershipRule =
  | 'only-paid-time'
  | 'known-paid-time'
  | 'opening-billing'
  | 'handled-notice'
  | 'refund-ends-access'
  | 'repeated-notice'
  | 'one-live-membership'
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
  readonly broken: Map<MembershipRule, string>;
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

function ownOf(look: Look, account: string): readonly ProviderMembership[] {
  return look.truth.memberships.filter((one) => one.account === account);
}

export function deservesAccess(
  look: Look,
  account: string,
  { refunded }: Pick<Facts, 'refunded'>
): boolean {
  return ownOf(look, account).some((one) =>
    hasPaidAccess(one, { atMs: look.atMs, refunded })
  );
}

function keptOf(
  { kept }: Look,
  { provider, id }: ProviderMembership
): KeptMembership | undefined {
  return kept.find((one) => one.provider === provider && one.id === id);
}

export function differenceAt(
  look: Look,
  membership: ProviderMembership,
  { refunded }: Facts
): string | null {
  const kept = keptOf(look, membership);
  const { id, standing, plan, endsAtPeriodEnd } = membership;
  if (kept === undefined) return `${id} is ${standing}, but nothing is kept`;
  const until = paidUntilMs(membership, refunded);
  const expected = {
    standing,
    plan,
    until: standing === 'incomplete' ? membership.periodEndMs : until,
    endsAtPeriodEnd: standing !== 'ended' && endsAtPeriodEnd,
  };
  const found = {
    standing: kept.standing,
    plan: kept.plan,
    until: refunded.has(placeOf(membership)) ? until : kept.periodEndMs,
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
  membership: ProviderMembership,
  { refunded }: Facts
): number | null {
  const known = keptOf(look, membership);
  const then = look.truth.memberships.find(
    (one) => placeOf(one) === placeOf(membership)
  );
  if (known === undefined || known.standing === 'incomplete') return null;
  const paidMs = then === undefined ? null : paidUntilMs(then, refunded);
  return paidMs === null || known.periodEndMs === null
    ? null
    : Math.min(known.periodEndMs, paidMs);
}

const knownPaidTime: Judge = ({ before, after, facts }) => {
  const { refunded } = facts;
  for (const membership of after.truth.memberships) {
    const { account } = membership;
    if (after.granted.has(account)) continue;
    if (!hasPaidAccess(membership, { atMs: after.atMs, refunded })) continue;
    const untilMs = knownPaidUntilMs(before, membership, facts);
    if (untilMs !== null && after.atMs <= untilMs + GRACE_MS)
      return `${account} paid ${membership.id} and the server knew, but has no access`;
  }
  return null;
};

export function isLinked(
  { links }: Look,
  { provider, customer }: ProviderMembership
): boolean {
  return links.some(
    (link) => link.provider === provider && link.customer === customer
  );
}

function reachable(
  look: Look,
  account: string,
  facts: Facts
): readonly ProviderMembership[] {
  const { refunded } = facts;
  return ownOf(look, account).filter(
    (one) =>
      isLinked(look, one) &&
      (isLive(one) || hasPaidAccess(one, { atMs: look.atMs, refunded }))
  );
}

function firstDifference(
  look: Look,
  memberships: readonly ProviderMembership[],
  facts: Facts
): string | null {
  for (const membership of memberships) {
    const difference = differenceAt(look, membership, facts);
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
  one: ProviderMembership
): boolean {
  return one.provider === provider && one.id === about;
}

const handledNotice: Judge = (turn) => {
  const deed = aloneIn(turn);
  if (!isApplied(deed)) return null;
  const { after, before, facts } = turn;
  const about = after.truth.memberships.filter(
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

function meaning(one: KeptMembership | undefined): string {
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
  for (const membership of after.truth.memberships) {
    const then = meaning(keptOf(before, membership));
    if (then === meaning(keptOf(after, membership))) continue;
    if (differenceAt(after, membership, facts) !== null)
      return `a repeated notice changed ${membership.id} from ${then}`;
  }
  return changedPayment(turn);
};

const oneLiveMembership: Judge = ({ after }) => {
  const seen = new Set<string>();
  for (const membership of after.truth.memberships) {
    if (!isLive(membership)) continue;
    if (seen.has(membership.account))
      return `${membership.account} pays for a second membership, ${membership.id}`;
    seen.add(membership.account);
  }
  return null;
};

const oneCheckout: Judge = (turn) => {
  const deed = aloneIn(turn);
  if (deed?.kind !== 'started-checkout' || deed.answer.kind !== 'done')
    return null;
  const { before } = turn;
  if (ownOf(before, deed.account).some(isLive))
    return `${deed.account} got a checkout while a membership is live`;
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
  for (const membership of after.truth.memberships) {
    const kept = keptOf(after, membership);
    if (kept !== undefined && kept.account !== membership.account)
      return `${membership.id} belongs to ${membership.account}, kept for ${kept.account}`;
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

const JUDGES: readonly (readonly [MembershipRule, Judge])[] = [
  ['only-paid-time', onlyPaidTime],
  ['known-paid-time', knownPaidTime],
  ['opening-billing', openingBilling],
  ['handled-notice', handledNotice],
  ['refund-ends-access', refundEndsAccess],
  ['repeated-notice', repeatedNotice],
  ['one-live-membership', oneLiveMembership],
  ['one-checkout', oneCheckout],
  ['stays-with-its-person', staysWithItsPerson],
  ['credit-matches', creditMatches],
  ['payments-match', paymentsMatch],
  ['trouble-is-told', troubleIsTold],
];

export function report(
  { broken }: Facts,
  rule: MembershipRule,
  evidence: string
): void {
  if (!broken.has(rule)) broken.set(rule, evidence);
}

function rememberTold(turn: Turn): void {
  const { before, facts } = turn;
  const deed = aloneIn(turn);
  if (deed === null) return;
  const refunded = before.truth.memberships.filter((one) =>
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
