import { defineAction } from '@platform/test-runtime-shared/define-action';
import type { Action } from '@platform/test-runtime-shared/effect';
import { gen } from '@platform/test-runtime-shared/fast-check';
import fc from 'fast-check';
import type { Deed } from './membership-judge';
import type { Answer } from './membership-server';
import type { MembershipWorld, Person } from './membership-world';
import { ACCOUNTS, ask, PEOPLE, undertake } from './membership-world';
import type { ProviderMembership } from './provider-record';
import { isLive } from './provider-record';

export type Weight =
  | number
  | ((world: MembershipWorld, person: Person) => number);

export function liveOf(
  { state }: MembershipWorld,
  person: Person
): ProviderMembership | null {
  const own = state.last?.truth.memberships.filter(
    (one) => one.account === ACCOUNTS[person] && isLive(one)
  );
  return own?.[0] ?? null;
}

function unpaidPages({ pages }: MembershipWorld, person: Person) {
  return pages.filter(
    ({ account, paid }) => account === ACCOUNTS[person] && !paid
  );
}

function paidPages({ pages }: MembershipWorld, person: Person) {
  return pages.filter(
    ({ account, paid, returned }) =>
      account === ACCOUNTS[person] && paid && !returned
  );
}

export function byPerson(args: {
  readonly name: string;
  readonly weight: Weight;
  readonly when?: (world: MembershipWorld, person: Person) => boolean;
  readonly act: (world: MembershipWorld, person: Person) => Promise<void>;
}): Action<MembershipWorld, [Person]> {
  const { act, name, weight, when = () => true } = args;
  const ready = (world: MembershipWorld) =>
    PEOPLE.filter((person) => when(world, person));
  return defineAction<MembershipWorld, [Person]>({
    name,
    weight: (world) => {
      if (typeof weight === 'number') return weight;
      return Math.max(0, ...ready(world).map((one) => weight(world, one)));
    },
    enabled: (world) => ready(world).length > 0,
    sample: (world) => {
      const people = ready(world);
      return gen(fc.constantFrom(...(people.length === 0 ? PEOPLE : people)));
    },
    act,
  });
}

function isUnreachable(
  { calls, nodes, state }: MembershipWorld,
  account: string
): boolean {
  const linked = state.last?.links.filter((one) => one.account === account);
  if (linked === undefined || linked.length === 0) return false;
  return linked.every(({ provider }) =>
    calls.down.has(nodes.get(provider)?.netNode ?? '')
  );
}

async function openPagesOf(
  { nodes, pages }: MembershipWorld,
  account: string
): Promise<number> {
  const open: string[] = [];
  for (const { id: provider, stripe } of nodes.all()) {
    const { data } = await stripe.checkout.sessions.list({ limit: 100 });
    const given = new Set(
      pages.flatMap((page) =>
        page.provider === provider && page.account === account
          ? [page.session]
          : []
      )
    );
    const customers = new Set(
      data.filter(({ id }) => given.has(id)).map(({ customer }) => customer)
    );
    open.push(
      ...data
        .filter((one) => one.status === 'open' && customers.has(one.customer))
        .map(({ id }) => id)
    );
  }
  return open.length;
}

function notePage(
  { nodes, pages }: MembershipWorld,
  account: string,
  answer: Answer
): void {
  if (answer.kind !== 'done' || answer.url === null) return;
  const session = /cs_[A-Za-z0-9_]+/.exec(answer.url)?.[0];
  if (session === undefined) return;
  const provider = nodes.checkout().id;
  if (pages.some((one) => one.session === session && one.provider === provider))
    return;
  pages.push({ account, provider, session, paid: false, returned: false });
}

export async function startCheckout(
  world: MembershipWorld,
  person: Person
): Promise<Deed> {
  const account = ACCOUNTS[person];
  const { calls, nodes, server } = world;
  const unreachable = calls.down.has(nodes.checkout().netNode);
  const answer = await ask(world, () => server.startCheckout(account));
  notePage(world, account, answer);
  const openPages =
    answer.kind === 'done' ? await openPagesOf(world, account) : 0;
  return { kind: 'started-checkout', account, answer, openPages, unreachable };
}

export async function payAt(
  { nodes, state }: MembershipWorld,
  page: MembershipWorld['pages'][number]
): Promise<void> {
  const node = nodes.get(page.provider);
  const answer = await node?.fetch(
    `${node.origin}/__admin/checkout/sessions/${page.session}/complete`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ card: '4242424242424242' }),
    }
  );
  await answer?.body?.cancel();
  if (answer?.ok === true) page.paid = true;
  state.record = null;
}

export const AT_PROVIDER: Deed = { kind: 'at-provider' };

export const PEOPLE_ACTIONS = [
  byPerson({
    name: 'startCheckout',
    weight: (world, person) => (liveOf(world, person) === null ? 9 : 2),
    act: (world, person) =>
      undertake(world, person, () => startCheckout(world, person)),
  }),
  byPerson({
    name: 'payCheckout',
    weight: 14,
    when: (world, person) => unpaidPages(world, person).length > 0,
    act: (world, person) =>
      undertake(world, `${person} at the provider`, async () => {
        const page = unpaidPages(world, person).at(-1);
        if (page !== undefined) await payAt(world, page);
        return AT_PROVIDER;
      }),
  }),
  byPerson({
    name: 'confirmCheckoutReturn',
    weight: 8,
    when: (world, person) => paidPages(world, person).length > 0,
    act: (world, person) =>
      undertake(world, person, async () => {
        const account = ACCOUNTS[person];
        const page = paidPages(world, person).at(-1);
        const unreachable = isUnreachable(world, account);
        if (page === undefined) return AT_PROVIDER;
        const { session: sessionId, provider } = page;
        const answer = await ask(world, () =>
          world.server.comeBack(account, { sessionId, provider })
        );
        page.returned ||= answer.kind === 'done';
        return { kind: 'came-back', account, answer, unreachable };
      }),
  }),
  byPerson({
    name: 'refreshMembership',
    weight: 5,
    act: (world, person) =>
      undertake(world, person, async () => {
        const account = ACCOUNTS[person];
        const unreachable = isUnreachable(world, account);
        const answer = await ask(world, () =>
          world.server.openBilling(account)
        );
        return { kind: 'opened-billing', account, answer, unreachable };
      }),
  }),
] as const;
