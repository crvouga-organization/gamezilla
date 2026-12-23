import { payAt, startCheckout } from './membership-actions';
import {
  deservesAccess,
  differenceAt,
  isLinked,
  report,
} from './membership-judge';
import type { Look } from './membership-record';
import { GRACE_MS } from './membership-record';
import type { MembershipWorld } from './membership-world';
import {
  ACCOUNTS,
  deliverAll,
  lookAround,
  PEOPLE,
  passTime,
} from './membership-world';
import { isLive } from './provider-record';

type Shown = Awaited<ReturnType<MembershipWorld['server']['shows']>>;

const HALF_AN_HOUR_MS = 30 * 60 * 1000;

function judgeKept({ facts }: MembershipWorld, now: Look): void {
  for (const membership of now.truth.memberships) {
    if (!isLive(membership) || !isLinked(now, membership)) continue;
    const difference = differenceAt(now, membership, facts);
    if (difference !== null) report(facts, 'newest-state', difference);
  }
}

function showsPaid(shown: Shown, atMs: number): boolean {
  if (shown === null) return false;
  if (shown.status === 'active' || shown.status === 'trialing') return true;
  return Date.parse(shown.current_period_end ?? '') + GRACE_MS >= atMs;
}

async function judgeAccess(
  { facts, server }: MembershipWorld,
  now: Look,
  account: string
): Promise<void> {
  const granted = now.granted.has(account);
  const deserved = deservesAccess(now, account, facts);
  if (granted !== deserved)
    report(
      facts,
      'access-follows-payment',
      `${account}: access ${String(granted)}, paid ${String(deserved)}`
    );
  const shown = await server.shows(account);
  if (showsPaid(shown, now.atMs) !== granted)
    report(
      facts,
      'shown-agrees',
      `${account}: shown ${JSON.stringify(shown)}, access ${String(granted)}`
    );
}

async function subscribeAgain(world: MembershipWorld): Promise<void> {
  const { facts, state } = world;
  for (const person of PEOPLE) {
    const account = ACCOUNTS[person];
    const { last } = state;
    if (last === null || last.granted.has(account)) continue;
    const deed = await startCheckout(world, person);
    const page = world.pages.findLast(
      (one) => one.account === account && !one.paid
    );
    if (page !== undefined) await payAt(world, page);
    await world.notices.collect();
    await deliverAll(world);
    const now = await lookAround(world);
    if (!now.granted.has(account))
      report(
        facts,
        'subscribes-again',
        `${account} subscribed again, answer ${JSON.stringify('answer' in deed ? deed.answer : null)}, but has no access`
      );
  }
}

export async function recover(world: MembershipWorld): Promise<void> {
  const { calls, notices, server, stops } = world;
  stops.calm();
  calls.calm();
  calls.down.clear();
  notices.held = false;
  await passTime(world, HALF_AN_HOUR_MS);
  for (const account of Object.values(ACCOUNTS))
    await server.openBilling(account);
  const now = await lookAround(world);
  judgeKept(world, now);
  for (const account of Object.values(ACCOUNTS))
    await judgeAccess(world, now, account);
  if (world.facts.broken.size === 0) await subscribeAgain(world);
}
