import {
  createMessageNamespace,
  isPlainRecord,
} from '@platform/message-shared/message';
import {
  defineOutboxConsumer,
  defineOutboxPassOn,
  OutboxConsumerRegistry,
} from '@platform/outbox-shared/define-consumer';
import { OUTBOX_DELIVERY_LEASE_MS } from '@platform/outbox-shared/delivery-claim';
import { drainOutbox } from '@platform/outbox-shared/drain';
import { runOutboxDrainRound } from '@platform/outbox-shared/drain-round';
import { Outbox } from '@platform/outbox-shared/outbox';
import {
  reconcileOutbox,
  reconcileOutboxPostgres,
} from '@platform/outbox-shared/reconcile';
import { syncOutboxSubscriptions } from '@platform/outbox-shared/subscriptions';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { isTransientConflict } from '@platform/sql-client-shared/transient-conflict';
import sql from '@platform/sql-shared/sql';
import {
  createFaultRecorder,
  type FaultRecorder,
} from '@platform/test-runtime-shared/fault-sites';
import type {
  Ports,
  Session,
} from '@platform/test-runtime-shared/runtime-types';
import { createOrderTables } from './fixture-tables';
import type { Findings } from './kept-contracts';
import { breakRule, noFindings } from './kept-contracts';
import type { Schedule } from './postgres-cluster';
import { scheduleOn } from './postgres-cluster';
import type { Engine, Store, StoreParts } from './server-store';
import { openStore } from './server-store';
import { LOCKED } from './sqlite-device';

export const KINDS = ['plain', 'late', 'slow', 'flaky', 'broken'] as const;
type Kind = (typeof KINDS)[number];

const MINUTE_MS = 60_000;
const LATE_MS = 20 * MINUTE_MS;
const SLOW_MS = 6 * MINUTE_MS;
const RETRY = { maxAttempts: 3, backoffMs: [1_000, 5_000] } as const;
const BATCH = 5;

export type OutboxArgs = { readonly engine: Engine };

type Placing = {
  readonly client: SqlClient;
  readonly store: (tx: SqlClient) => Promise<void>;
  readonly send: (tx: SqlClient) => Promise<void>;
  readonly decide: () => void;
};

export type OutboxParts = StoreParts & {
  readonly drainWith?: typeof drainOutbox;
  readonly placeWith?: (placing: Placing) => Promise<void>;
};

type OutboxRule =
  | 'event-with-its-transaction'
  | 'effect-once'
  | 'failed-leaves-nothing'
  | 'not-before-due'
  | 'older-first'
  | 'known-reason'
  | 'every-event-delivered'
  | 'bad-event-stops-nobody';

type Order = {
  readonly id: string;
  readonly kind: Kind;
  readonly dueAt: number;
  isRefused: boolean;
  confirmed: boolean;
};

export type OutboxWorld = {
  readonly args: OutboxArgs;
  readonly parts: OutboxParts;
  readonly ports: Ports;
  readonly store: Store;
  readonly schedule: Schedule;
  readonly faults: FaultRecorder;
  readonly orders: Map<string, Order>;
  readonly mailed: Map<string, number>;
  readonly failures: Map<string, number>;
  readonly starts: Map<string, number>;
  readonly findings: Findings<OutboxRule>;
  readonly tally: {
    running: number;
    attempts: number;
    rounds: number;
    faults: number;
    refused: number;
  };
};

const isOrder = (value: unknown): value is { readonly kind: string } =>
  isPlainRecord(value) && typeof value['kind'] === 'string';
const OrderPlaced = createMessageNamespace('storage', 'orders')(
  'placed',
  isOrder
);

const prepareFor =
  (engine: Engine) =>
  async (client: SqlClient): Promise<void> => {
    await createOrderTables(client);
    if (engine === 'sqlite') await reconcileOutbox(client);
    else await reconcileOutboxPostgres(client);
  };

export async function startOutbox(
  session: Session,
  args: OutboxArgs,
  parts: OutboxParts
): Promise<OutboxWorld> {
  const { engine } = args;
  const schedule = scheduleOn(session);
  const store = await openStore(
    { engine, prepare: prepareFor(engine), session, parts },
    schedule
  );
  session.onDispose(() => store.close());
  return {
    args,
    parts,
    ports: session.ports,
    store,
    schedule,
    faults: createFaultRecorder(),
    orders: new Map(),
    mailed: new Map(),
    failures: new Map(),
    starts: new Map(),
    findings: noFindings(),
    tally: { running: 0, attempts: 0, rounds: 0, faults: 0, refused: 0 },
  };
}

type Pass = { readonly seen: Order[] };

function noteStart(world: OutboxWorld, pass: Pass, id: string): Order {
  const { orders, ports, findings, failures, starts } = world;
  const order = orders.get(id);
  if (order === undefined) throw new Error(`nobody placed ${id}`);
  starts.set(id, (starts.get(id) ?? 0) + 1);
  const isRetried = (known: string): boolean => (starts.get(known) ?? 0) > 1;
  const now = ports.clock.now();
  if (now < order.dueAt)
    breakRule(
      findings,
      'not-before-due',
      `${id} ran ${String(order.dueAt - now)} ms before it was due`
    );
  const previous = pass.seen.at(-1);
  if (
    previous !== undefined &&
    previous.dueAt > order.dueAt &&
    !failures.has(order.id) &&
    !failures.has(previous.id) &&
    !isRetried(order.id) &&
    !isRetried(previous.id)
  )
    breakRule(findings, 'older-first', `${previous.id} ran before ${id}`);
  pass.seen.push(order);
  return order;
}

function consumersOf(world: OutboxWorld): OutboxConsumerRegistry {
  const { mailed, failures, tally, ports } = world;
  const registry = new OutboxConsumerRegistry();
  const pass: Pass = { seen: [] };
  registry.register(
    defineOutboxConsumer({
      id: 'count-order',
      on: OrderPlaced,
      retryPolicy: RETRY,
      handler: async ({ tx, eventId = '' }) => {
        const { kind } = noteStart(world, pass, eventId);
        tally.attempts += 1;
        await tx.run(
          sql`INSERT INTO effects (attempt, event) VALUES (${`attempt-${String(tally.attempts)}`}, ${eventId})`
        );
        const failed = failures.get(eventId) ?? 0;
        if (kind !== 'broken' && (kind !== 'flaky' || failed > 0)) return;
        failures.set(eventId, failed + 1);
        throw new Error(`${eventId} cannot be counted yet`);
      },
    })
  );
  registry.register(
    defineOutboxPassOn({
      id: 'mail-order',
      on: OrderPlaced,
      retryPolicy: RETRY,
      passOn: async ({ eventId = '' }, { kind }) => {
        if (kind === 'slow')
          await new Promise<void>((done) => {
            ports.timers.setTimeout(done, SLOW_MS);
          });
        mailed.set(eventId, (mailed.get(eventId) ?? 0) + 1);
      },
    })
  );
  return registry;
}

function hasKnownReason(error: unknown, isReachable: boolean): boolean {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String(error.code)
      : '';
  return !isReachable || isTransientConflict(error) || code === 'SQLITE_IOERR';
}

type Ended = 'done' | 'failed' | 'unclear';

function onWorker(
  world: OutboxWorld,
  worker: number,
  body: (client: SqlClient) => Promise<void>,
  ended: (how: Ended, error: unknown) => void
): void {
  const { store, tally, schedule } = world;
  tally.running += 1;
  const attempt = async (): Promise<void> => {
    const { client, isReachable } = store.connectionOf(worker);
    try {
      await body(await client);
      ended('done', null);
    } catch (error) {
      ended(isReachable() ? 'failed' : 'unclear', error);
      if (!hasKnownReason(error, isReachable()) && !(error instanceof Refusal))
        breakRule(world.findings, 'known-reason', String(error));
    }
  };
  schedule(() => {
    void attempt().finally(() => {
      tally.running -= 1;
    });
  });
}

class Refusal extends Error {}

const envOf = ({ clock, createId }: Ports) => ({
  now: () => new Date(clock.now()),
  createId,
});

async function drain(
  world: OutboxWorld,
  db: SqlClient,
  scope: {
    readonly eventIds?: readonly string[];
    readonly reconcileSinceMs?: number;
  },
  beforeDelivery: () => Promise<void> = async () => undefined
): Promise<void> {
  const { ports, parts } = world;
  await (parts.drainWith ?? drainOutbox)({
    db,
    clock: ports.clock,
    createId: ports.createId,
    registry: consumersOf(world),
    limit: BATCH,
    observePhase: async (phase, run) => {
      if (phase === 'outbox-commit') await beforeDelivery();
      return run();
    },
    ...scope,
  });
}

export function placeOrder(
  world: OutboxWorld,
  worker: number,
  kind: Kind,
  how: 'commit' | 'roll back' | 'deliver'
): void {
  const { orders, ports } = world;
  const id = `order-${String(orders.size + 1)}`;
  const dueAt = ports.clock.now() + (kind === 'late' ? LATE_MS : 0);
  const order: Order = { id, kind, dueAt, isRefused: false, confirmed: false };
  orders.set(id, order);
  sendOrder(world, worker, order, how);
}

const placeTogether = ({
  client,
  store,
  send,
  decide,
}: Placing): Promise<void> =>
  client.transaction(async (tx) => {
    await store(tx);
    await send(tx);
    decide();
  });

export function sendOrder(
  world: OutboxWorld,
  worker: number,
  order: Order,
  how: 'commit' | 'roll back' | 'deliver'
): void {
  const { ports, parts, tally } = world;
  const { id, kind, dueAt } = order;
  onWorker(
    world,
    worker,
    async (client) => {
      await (parts.placeWith ?? placeTogether)({
        client,
        store: async (tx) => {
          await tx.run(
            sql`INSERT INTO orders (id) VALUES (${id}) ON CONFLICT (id) DO NOTHING`
          );
        },
        send: (tx) =>
          new Outbox({ tx, env: envOf(ports) }).send({
            id,
            message: OrderPlaced({ kind }),
            availableAt: new Date(dueAt),
          }),
        decide: () => {
          if (how === 'roll back') throw new Refusal('the order was withdrawn');
        },
      });
      order.confirmed = true;
      if (how === 'deliver') await drain(world, client, { eventIds: [id] });
    },
    (_how, error) => {
      if (!(error instanceof Refusal)) return;
      order.isRefused = true;
      tally.refused += 1;
    }
  );
}

type Watching = {
  readonly beforeDelivery?: () => Promise<void>;
  readonly ended?: () => void;
};

export function runRound(
  world: OutboxWorld,
  worker: number,
  { beforeDelivery, ended }: Watching = {}
): void {
  const { ports, tally } = world;
  const { clock } = ports;
  onWorker(
    world,
    worker,
    async (db) => {
      const registry = consumersOf(world);
      await runOutboxDrainRound(
        { db, clock, createId: ports.createId, registry },
        async ({ reconcileSinceMs }) => {
          await syncOutboxSubscriptions(db, { clock, registry });
          await drain(world, db, { reconcileSinceMs }, beforeDelivery);
        }
      );
    },
    () => {
      tally.rounds += 1;
      ended?.();
    }
  );
}

export const TAKEOVERS = ['begun', 'finished'] as const;

export function standStill(
  world: OutboxWorld,
  worker: number,
  other: number,
  takeover: (typeof TAKEOVERS)[number]
): void {
  const { promise: canGoOn, resolve: goOn } = Promise.withResolvers<void>();
  const deliveries = { held: 0 };
  const takeOver = (): void =>
    runRound(world, other, {
      beforeDelivery: async () => {
        if (takeover === 'begun') goOn();
      },
      ended: goOn,
    });
  runRound(world, worker, {
    beforeDelivery: () => {
      deliveries.held += 1;
      if (deliveries.held === 1) {
        world.ports.timers.setTimeout(takeOver, OUTBOX_DELIVERY_LEASE_MS + 1);
        world.faults.visit('workerStandsStill', [worker, takeover], true);
      }
      return canGoOn;
    },
  });
}

type Stored = {
  readonly orders: ReadonlySet<string>;
  readonly events: ReadonlySet<string>;
  readonly effects: ReadonlyMap<string, number>;
};

const ORDERS = sql<{ id: string }>`SELECT id FROM orders`;
const EVENTS = sql<{ id: string }>`SELECT id FROM outbox_events`;
const EFFECTS = sql<{
  event: string;
  times: number;
}>`SELECT event, COUNT(*) AS times FROM effects GROUP BY event`;

async function storedBy({ store }: OutboxWorld): Promise<Stored | null> {
  if (await store.isLocked()) return null;
  const orders = await store.committed(ORDERS);
  const events = await store.committed(EVENTS);
  const effects = await store.committed(EFFECTS);
  return {
    orders: new Set(orders.map(({ id }) => id)),
    events: new Set(events.map(({ id }) => id)),
    effects: new Map(effects.map(({ event, times }) => [event, Number(times)])),
  };
}

function judgeTransaction(
  { findings, mailed }: OutboxWorld,
  stored: Stored,
  { id }: Order
): void {
  const isPlaced = stored.orders.has(id);
  const runs = (stored.effects.get(id) ?? 0) + (mailed.get(id) ?? 0);
  if (isPlaced !== stored.events.has(id))
    breakRule(
      findings,
      'event-with-its-transaction',
      `${id} was ${isPlaced ? 'committed without its event' : 'not committed and has an event'}`
    );
  if (!isPlaced && runs > 0)
    breakRule(
      findings,
      'event-with-its-transaction',
      `${id} was never committed and ran`
    );
}

export async function judgeOutbox(world: OutboxWorld): Promise<void> {
  const { findings, orders } = world;
  const stored = await storedBy(world);
  if (stored === null) {
    breakRule(findings, 'known-reason', LOCKED);
    return;
  }
  for (const order of orders.values()) {
    const { id, kind } = order;
    judgeTransaction(world, stored, order);
    const effects = stored.effects.get(id) ?? 0;
    if (effects > 1)
      breakRule(
        findings,
        'effect-once',
        `${id} was counted ${String(effects)} times`
      );
    if (kind === 'broken' && effects > 0)
      breakRule(
        findings,
        'failed-leaves-nothing',
        `${id} always fails and was counted`
      );
  }
}

async function undelivered(world: OutboxWorld): Promise<string | null> {
  const { orders, mailed } = world;
  const stored = await storedBy(world);
  if (stored === null) return null;
  for (const { id, kind } of orders.values()) {
    const isDelivered =
      mailed.has(id) && (kind === 'broken' || stored.effects.has(id));
    if (stored.orders.has(id) && !isDelivered) return id;
  }
  return null;
}

const RECOVERY_ROUNDS = 8;

export async function finishOutbox(
  world: OutboxWorld,
  pass: (ms: number) => Promise<void>
): Promise<void> {
  const { orders, findings } = world;
  await pass(LATE_MS);
  for (let round = 0; round < RECOVERY_ROUNDS; round += 1) {
    if ((await undelivered(world)) === null) break;
    runRound(world, round % 2);
    await pass(SLOW_MS + MINUTE_MS);
  }
  const waiting = await undelivered(world);
  const hasBadEvent = [...orders.values()].some(
    ({ kind }) => kind === 'broken'
  );
  if (waiting !== null)
    breakRule(
      findings,
      hasBadEvent ? 'bad-event-stops-nobody' : 'every-event-delivered',
      `${waiting} was committed and never delivered`
    );
  await judgeOutbox(world);
}
