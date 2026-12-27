import type { ServerTrouble } from '@platform/sql-client-harness/server-trouble';
import { createServerTrouble } from '@platform/sql-client-harness/server-trouble';
import type { Turnstile } from '@platform/sql-client-harness/turnstile';
import { createTurnstile } from '@platform/sql-client-harness/turnstile';
import {
  createFaultRecorder,
  type FaultRecorder,
} from '@platform/test-runtime-shared/fault-sites';
import type { Rng } from '@platform/test-runtime-shared/rng';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import type { HarnessBillingProviders } from '@product/test-world-harness/billing';
import type { Deed, Facts } from './membership-judge';
import { judge } from './membership-judge';
import type { KeptMembership, Look } from './membership-record';
import {
  paidUntilMs,
  readKept,
  readLinks,
  readPayments,
} from './membership-record';
import type {
  Answer,
  MembershipDatabase,
  MembershipServer,
} from './membership-server';
import {
  openMembershipDatabase,
  openMembershipServer,
} from './membership-server';
import type { ProviderRecord } from './provider-record';
import {
  isLive,
  openPaymentProviders,
  placeOf,
  readProviders,
} from './provider-record';
import type { Notice, Notices, ProviderCalls } from './provider-trouble';
import { createNotices, createProviderCalls } from './provider-trouble';

export const PEOPLE = ['ann', 'ben'] as const;

export type Person = (typeof PEOPLE)[number];

export const ACCOUNTS: Readonly<Record<Person, string>> = {
  ann: '11111111-1111-4111-8111-111111111111',
  ben: '22222222-2222-4222-8222-222222222222',
};

export type MembershipParts = {
  readonly actions?: readonly string[];
  readonly server?: (
    server: MembershipServer,
    around: Pick<MembershipWorld, 'db' | 'nodes'>
  ) => MembershipServer;
};

type CheckoutPage = {
  readonly account: string;
  readonly provider: string;
  readonly session: string;
  paid: boolean;
  returned: boolean;
};

type Round = {
  readonly deeds: Deed[];
  readonly busy: Set<string>;
  readonly opened: Promise<Look>;
  running: number;
  disturbed: boolean;
};

export type MembershipWorld = {
  readonly session: Session;
  readonly rng: Rng;
  readonly now: () => number;
  readonly pause: () => Promise<void>;
  readonly nodes: HarnessBillingProviders;
  readonly tick: () => void;
  readonly db: MembershipDatabase;
  readonly server: MembershipServer;
  readonly stops: ServerTrouble;
  readonly faults: FaultRecorder;
  readonly calls: ProviderCalls;
  readonly notices: Notices;
  readonly turnstile: Turnstile;
  readonly facts: Facts;
  readonly pages: CheckoutPage[];
  readonly state: {
    round: Round | null;
    last: Look | null;
    record: ProviderRecord | null;
    providersAtMs: number;
    workedAtMs: number;
  };
};

const PROVIDERS_MOVE_EVERY_MS = 500;
const MINUTE_MS = 60_000;

async function truthOf(world: MembershipWorld): Promise<ProviderRecord> {
  const { facts, nodes, state } = world;
  const known = state.record;
  if (known !== null) return known;
  const record = await readProviders(nodes);
  state.record = record;
  const atMs = world.now();
  for (const membership of record.memberships) {
    const until = paidUntilMs(membership, facts.refunded);
    if (until === null) continue;
    const best = facts.paidUntil.get(placeOf(membership))?.untilMs ?? 0;
    facts.paidUntil.set(placeOf(membership), {
      account: membership.account,
      untilMs: Math.max(best, until, isLive(membership) ? atMs : 0),
    });
  }
  return record;
}

async function look(world: MembershipWorld): Promise<Look> {
  const { db, server } = world;
  const granted = new Set<string>();
  const kept: KeptMembership[] = [];
  for (const account of Object.values(ACCOUNTS)) {
    if (await server.grants(account)) granted.add(account);
    kept.push(...(await readKept(db, account, world.now())));
  }
  return {
    truth: await truthOf(world),
    kept,
    payments: await readPayments(db),
    links: await readLinks(db),
    granted,
    atMs: world.now(),
  };
}

function shuffled<T>(items: readonly T[], rng: Rng): readonly T[] {
  return items
    .map((item) => ({ item, place: rng.next() }))
    .sort((a, b) => a.place - b.place)
    .map(({ item }) => item);
}

export async function deliver(
  { notices, stops }: MembershipWorld,
  notice: Notice,
  repeat?: number
): Promise<boolean> {
  try {
    return await stops.during(() => notices.deliver(notice, repeat));
  } catch {
    notices.cutShort.add(notice);
    return false;
  }
}

export async function deliverAll(world: MembershipWorld): Promise<void> {
  const { notices, rng } = world;
  for (const notice of shuffled(notices.waiting, rng))
    await deliver(world, notice);
}

async function hearNews({ notices, state }: MembershipWorld): Promise<void> {
  if (await notices.collect()) state.record = null;
}

async function catchUp(world: MembershipWorld): Promise<void> {
  const { notices, server, state, stops } = world;
  const nowMs = world.now();
  if (nowMs - state.providersAtMs >= PROVIDERS_MOVE_EVERY_MS) {
    state.providersAtMs = nowMs;
    world.tick();
    await hearNews(world);
  }
  if (nowMs - state.workedAtMs < MINUTE_MS) return;
  state.workedAtMs = nowMs;
  await truthOf(world);
  if (!notices.held) await deliverAll(world);
  await stops.during(() => server.work()).catch(() => undefined);
}

const CHUNKS = 4;

export async function passTime(
  world: MembershipWorld,
  ms: number
): Promise<void> {
  const isShort = ms < CHUNKS * MINUTE_MS;
  const stepMs = Math.ceil(isShort ? ms : ms / CHUNKS);
  for (let step = 0; step < (isShort ? 1 : CHUNKS); step += 1) {
    await world.session.advanceTime(stepMs);
    await catchUp(world);
  }
}

async function openRound(world: MembershipWorld): Promise<Look> {
  const { facts, state } = world;
  await catchUp(world);
  const now = await look(world);
  const { last } = state;
  if (last !== null)
    judge({ before: last, after: now, deeds: [], disturbed: true, facts });
  state.last = now;
  return now;
}

export async function lookAround(world: MembershipWorld): Promise<Look> {
  return await openRound(world);
}

async function closeRound(world: MembershipWorld, round: Round): Promise<void> {
  const { calls, facts, state, stops } = world;
  const before = await round.opened;
  await hearNews(world);
  const after = await look(world);
  const { deeds, disturbed } = round;
  judge({ before, after, deeds, disturbed, facts });
  state.last = after;
  state.round = null;
  stops.calm();
  calls.calm();
}

export async function undertake(
  world: MembershipWorld,
  flow: string,
  perform: () => Promise<Deed>
): Promise<void> {
  const { state, turnstile } = world;
  const round = (state.round ??= {
    deeds: [],
    busy: new Set(),
    opened: openRound(world),
    running: 0,
    disturbed: false,
  });
  if (round.busy.has(flow)) return;
  round.busy.add(flow);
  round.running += 1;
  turnstile.expect(flow);
  try {
    await round.opened;
    await turnstile.start(flow);
    round.deeds.push(await perform());
  } finally {
    turnstile.leave(flow);
    round.running -= 1;
  }
  if (round.running === 0) await closeRound(world, round);
}

export async function ask(
  { stops }: MembershipWorld,
  work: () => Promise<Answer>
): Promise<Answer> {
  try {
    return await stops.during(work);
  } catch {
    return { kind: 'failed' };
  }
}

function movingClock(session: Session): {
  readonly now: () => number;
  readonly move: () => void;
} {
  const rng = session.ports.rng.fork('server clock');
  const drift = { ms: 0 };
  return {
    now: () => session.ports.clock.now() + drift.ms,
    move: () => {
      drift.ms += 1 + Math.floor(rng.next() * 4);
    },
  };
}

type Running = Pick<
  MembershipWorld,
  'now' | 'turnstile' | 'stops' | 'calls' | 'faults'
>;

function openTrouble(
  session: Session,
  state: MembershipWorld['state']
): Running {
  const { now, move } = movingClock(session);
  const struck = (): void => {
    if (state.round !== null) state.round.disturbed = true;
  };
  const inner = createTurnstile(session.ports.rng.fork('turnstile'));
  const pause = async (): Promise<void> => {
    move();
    await inner.pause();
  };
  const turnstile = { ...inner, pause };
  const faults = createFaultRecorder();
  return {
    faults,
    now,
    turnstile,
    stops: createServerTrouble({
      faults,
      turnstile,
      struck,
      restart: () => Promise.resolve(),
    }),
    calls: createProviderCalls({
      faults,
      pause,
      struck,
      changed: () => {
        state.record = null;
      },
    }),
  };
}

export async function startMembership(
  session: Session,
  parts: MembershipParts
): Promise<MembershipWorld> {
  const state: MembershipWorld['state'] = {
    round: null,
    last: null,
    record: null,
    providersAtMs: session.ports.clock.now(),
    workedAtMs: 0,
  };
  const running = openTrouble(session, state);
  const { calls, now, stops, turnstile } = running;
  const { nodes, tick } = await openPaymentProviders(
    session,
    () => state.providersAtMs
  );
  const db = await openMembershipDatabase(session, Object.values(ACCOUNTS));
  const opened = await openMembershipServer({
    session,
    db,
    served: stops.watch(db),
    nodes,
    now,
    hop: calls.hop,
  });
  const server = parts.server?.(opened, { db, nodes }) ?? opened;
  return {
    ...running,
    session,
    rng: session.ports.rng.fork('order'),
    pause: turnstile.pause,
    nodes,
    tick,
    db,
    server,
    notices: createNotices({
      nodes,
      now,
      faults: running.faults,
      receive: server.receive,
    }),
    facts: {
      refunded: new Set(),
      paidUntil: new Map(),
      broken: new Map(),
      told: new Set(),
    },
    pages: [],
    state,
  };
}
