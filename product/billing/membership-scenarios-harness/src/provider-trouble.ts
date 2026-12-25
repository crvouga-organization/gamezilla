import type {
  HarnessBillingProvider,
  HarnessBillingProviders,
} from '@product/test-world-harness/billing';
import type { ProviderHop } from './membership-server';
import { placeOf } from './provider-record';

export type CallTrouble = {
  readonly kind: 'refused' | 'never-arrives' | 'answer-is-lost';
  readonly at: number;
};

export type ProviderCalls = {
  readonly hop: ProviderHop;
  readonly down: Set<string>;
  readonly expect: (trouble: CallTrouble) => void;
  readonly calm: () => void;
  readonly isExpected: () => boolean;
};

function refusal(): Response {
  return Response.json(
    { error: { type: 'api_error', message: 'Not available right now.' } },
    { status: 503, headers: { 'stripe-should-retry': 'false' } }
  );
}

export function createProviderCalls(args: {
  readonly pause: () => Promise<void>;
  readonly struck: () => void;
  readonly changed: () => void;
}): ProviderCalls {
  const down = new Set<string>();
  const state: { next: CallTrouble | null; seen: number } = {
    next: null,
    seen: 0,
  };
  const due = (): CallTrouble['kind'] | null => {
    if (state.next === null) return null;
    state.seen += 1;
    if (state.seen !== state.next.at) return null;
    const { kind } = state.next;
    state.next = null;
    args.struck();
    return kind;
  };
  return {
    down,
    hop: (to, inner) => async (input, init) => {
      await args.pause();
      if (down.has(to)) {
        args.struck();
        return refusal();
      }
      const trouble = due();
      if (trouble === 'refused') return refusal();
      if (trouble === 'never-arrives')
        throw new TypeError('the request never arrived');
      if ((init?.method ?? 'GET') !== 'GET') args.changed();
      const answer = await inner(input, init);
      await args.pause();
      if (trouble === 'answer-is-lost')
        throw new TypeError('the answer never arrived');
      return answer;
    },
    expect: (trouble) => {
      state.next = trouble;
      state.seen = 0;
    },
    calm: () => {
      state.next = null;
    },
    isExpected: () => state.next !== null,
  };
}

export type Notice = {
  readonly provider: string;
  readonly id: string;
  readonly type: string;
  readonly about: string | null;
  readonly body: string;
};

export type Notices = {
  readonly waiting: Notice[];
  readonly handled: Notice[];
  readonly cutShort: Set<Notice>;
  readonly collect: () => Promise<boolean>;
  readonly deliver: (notice: Notice) => Promise<boolean>;
  held: boolean;
};

function membershipIn(type: string, subject: object): string | null {
  if (!type.startsWith('customer.subscription.')) return null;
  return 'id' in subject && typeof subject.id === 'string' ? subject.id : null;
}

const FEW = 5;

async function newsAt(
  { id: provider, stripe }: HarnessBillingProvider,
  seen: ReadonlySet<string>
) {
  const isNew = ({ id }: { readonly id: string }) =>
    !seen.has(placeOf({ provider, id }));
  const { data: latest } = await stripe.events.list({ limit: FEW });
  const fresh = latest.filter(isNew);
  if (fresh.length < FEW) return fresh.reverse();
  const { data } = await stripe.events.list({ limit: 100 });
  return data.filter(isNew).reverse();
}

function createWanted(
  nodes: HarnessBillingProviders
): (provider: string) => Promise<ReadonlySet<string>> {
  const wanted = new Map<string, ReadonlySet<string>>();
  return async (provider) => {
    const known = wanted.get(provider);
    if (known !== undefined) return known;
    const endpoints = await nodes.get(provider)?.stripe.webhookEndpoints.list();
    const types = new Set<string>(
      endpoints?.data.flatMap(({ enabled_events }) => enabled_events)
    );
    wanted.set(provider, types);
    return types;
  };
}

async function signed(
  { stripe, webhookSecret: secret }: HarnessBillingProvider,
  { body: payload }: Notice,
  nowMs: number
): Promise<RequestInit> {
  const signature = await stripe.webhooks.generateTestHeaderStringAsync({
    payload,
    secret,
    timestamp: Math.floor(nowMs / 1000),
  });
  return {
    method: 'POST',
    headers: { 'stripe-signature': signature },
    body: payload,
  };
}

export function createNotices(args: {
  readonly nodes: HarnessBillingProviders;
  readonly now: () => number;
  readonly receive: (provider: string, init: RequestInit) => Promise<number>;
}): Notices {
  const { nodes, now } = args;
  const seen = new Set<string>();
  const waiting: Notice[] = [];
  const handled: Notice[] = [];
  const wantedAt = createWanted(nodes);
  return {
    waiting,
    handled,
    cutShort: new Set(),
    held: false,
    collect: async () => {
      const before = seen.size;
      for (const node of nodes.all()) {
        const types = await wantedAt(node.id);
        for (const event of await newsAt(node, seen)) {
          seen.add(placeOf({ provider: node.id, id: event.id }));
          if (!types.has(event.type)) continue;
          waiting.push({
            provider: node.id,
            id: event.id,
            type: event.type,
            about: membershipIn(event.type, event.data.object),
            body: JSON.stringify(event),
          });
        }
      }
      return seen.size > before;
    },
    deliver: async (notice) => {
      const node = nodes.get(notice.provider);
      if (node === undefined) return false;
      const init = await signed(node, notice, now());
      const status = await args.receive(notice.provider, init);
      if (status >= 300) return false;
      const at = waiting.indexOf(notice);
      if (at >= 0) waiting.splice(at, 1);
      if (!handled.includes(notice)) handled.push(notice);
      return true;
    },
  };
}
