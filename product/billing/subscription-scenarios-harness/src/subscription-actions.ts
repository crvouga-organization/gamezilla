import { defineAction } from '@platform/test-runtime-shared/define-action';
import type { Action } from '@platform/test-runtime-shared/effect';
import { gen } from '@platform/test-runtime-shared/fast-check';
import fc from 'fast-check';
import type { ProviderSubscription } from './provider-record';
import { isLive } from './provider-record';
import type { Deed } from './subscription-judge';
import type { Answer } from './subscription-server';
import type { Person, SubscriptionWorld } from './subscription-world';
import { ACCOUNTS, ask, PEOPLE, undertake } from './subscription-world';

export type Weight =
  | number
  | ((world: SubscriptionWorld, person: Person) => number);

export function liveOf(
  { state }: SubscriptionWorld,
  person: Person
): ProviderSubscription | null {
  const own = state.last?.truth.subscriptions.filter(
    (one) => one.account === ACCOUNTS[person] && isLive(one)
  );
  return own?.[0] ?? null;
}

function unpaidPages({ pages }: SubscriptionWorld, person: Person) {
  return pages.filter(
    ({ account, paid }) => account === ACCOUNTS[person] && !paid
  );
}

function paidPages({ pages }: SubscriptionWorld, person: Person) {
  return pages.filter(
    ({ account, paid, returned }) =>
      account === ACCOUNTS[person] && paid && !returned
  );
}

export function byPerson(args: {
  readonly name: string;
  readonly weight: Weight;
  readonly when?: (world: SubscriptionWorld, person: Person) => boolean;
  readonly act: (world: SubscriptionWorld, person: Person) => Promise<void>;
}): Action<SubscriptionWorld, [Person]> {
  const { act, name, weight, when = () => true } = args;
  const ready = (world: SubscriptionWorld) =>
    PEOPLE.filter((person) => when(world, person));
  return defineAction<SubscriptionWorld, [Person]>({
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
  { calls, nodes, state }: SubscriptionWorld,
  account: string
): boolean {
  const linked = state.last?.links.filter((one) => one.account === account);
  if (linked === undefined || linked.length === 0) return false;
  return linked.every(({ provider }) =>
    calls.down.has(nodes.get(provider)?.netNode ?? '')
  );
}

async function openPagesOf(
  { nodes, pages }: SubscriptionWorld,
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
  { nodes, pages }: SubscriptionWorld,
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
  world: SubscriptionWorld,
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
  { nodes, state }: SubscriptionWorld,
  page: SubscriptionWorld['pages'][number]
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
    name: 'refreshSubscription',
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
