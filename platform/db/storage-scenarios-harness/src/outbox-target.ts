import type { Observation } from '@platform/deterministic-scenario-shared/features';
import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import { combineFaults } from '@platform/deterministic-scenario-shared/system-definition';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import type {
  FaultSpec,
  ScenarioTarget,
} from '@platform/deterministic-scenario-shared/target';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { defineRuntime } from '@platform/test-runtime-shared/define-runtime';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import { gen } from '@platform/test-runtime-shared/fast-check';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import fc from 'fast-check';
import { keptContracts } from './kept-contracts';
import type { OutboxArgs, OutboxParts, OutboxWorld } from './outbox-world';
import {
  finishOutbox,
  judgeOutbox,
  KINDS,
  placeOrder,
  runRound,
  sendOrder,
  standStill,
  startOutbox,
  TAKEOVERS,
} from './outbox-world';
import { ENGINES } from './server-store';
import {
  acceptsStoreFault,
  STORE_FAULTS,
  storeFaultActions,
  watchStoreFaults,
} from './store-faults';

const WORKERS = 2;
const MOST_RUNNING = 4;
const MOST_ORDERS = 8;
const LAST_STATEMENT = 12;
const HOW = ['commit', 'roll back', 'deliver'] as const;

const worker = fc.nat({ max: WORKERS - 1 });
const hasRoom = ({ tally }: OutboxWorld): boolean =>
  tally.running < MOST_RUNNING;
const repeatable = ({ orders }: OutboxWorld) =>
  [...orders.values()].filter(({ isRefused }) => !isRefused);

const place = defineAction({
  name: 'placeOrder',
  enabled: (world: OutboxWorld) =>
    hasRoom(world) && world.orders.size < MOST_ORDERS,
  weight: 6,
  sample: () =>
    gen(
      fc.tuple(
        worker,
        fc.constantFrom(...KINDS),
        fc.constantFrom('commit', 'deliver', ...HOW)
      )
    ),
  act: placeOrder,
});

const round = defineAction({
  name: 'runRound',
  enabled: hasRoom,
  weight: 5,
  sample: () => gen(fc.tuple(worker)),
  act: (world: OutboxWorld, index: number) => {
    const eligible = canStandStill(world);
    runRound(world, index, {
      beforeDelivery: async () => {
        if (eligible)
          for (const takeover of TAKEOVERS)
            world.faults.visit(
              'workerStandsStill',
              [index, takeover],
              false,
              'replace'
            );
      },
    });
  },
});

const sendAgain = defineAction({
  name: 'sendAgain',
  enabled: (world: OutboxWorld) =>
    hasRoom(world) && repeatable(world).length > 0,
  weight: 2,
  sample: (world: OutboxWorld) =>
    gen(fc.tuple(worker, fc.nat({ max: repeatable(world).length - 1 }))),
  act: (world: OutboxWorld, index: number, at: number) => {
    const order = repeatable(world)[at];
    if (order === undefined) return;
    sendOrder(world, index, order, 'commit');
    world.faults.visit('sendAgain', [index, at], true, { phase: 'retry' });
  },
});

function canStandStill(world: OutboxWorld) {
  return (
    hasRoom(world) &&
    [...world.orders.keys()].some((id) => !world.mailed.has(id))
  );
}

const workerStandsStill = defineAction({
  name: 'workerStandsStill',
  enabled: canStandStill,
  weight: 4,
  sample: () => gen(fc.tuple(worker, fc.constantFrom(...TAKEOVERS))),
  act: (
    world: OutboxWorld,
    index: number,
    takeover: (typeof TAKEOVERS)[number]
  ) => standStill(world, index, (index + 1) % WORKERS, takeover),
});

function offerOutboxFaults(world: OutboxWorld) {
  if (!hasRoom(world)) return;
  const { orders, ports, mailed, tally, faults } = world;
  const ready =
    tally.running === 0 &&
    [...orders.values()].some(
      ({ id, dueAt, confirmed }) =>
        confirmed && !mailed.has(id) && dueAt <= ports.clock.now()
    );
  const repeats = repeatable(world);
  for (let index = 0; index < WORKERS; index++) {
    for (const at of repeats.keys())
      faults.visit('sendAgain', [index, at], false, {
        placement: 'after',
        phase: 'retry',
      });
    if (ready)
      for (const takeover of TAKEOVERS)
        faults.visit('workerStandsStill', [index, takeover], false, 'after');
  }
}

const watchOutboxFaults = combineFaults<OutboxWorld>(
  watchStoreFaults,
  (world, step) => {
    const finish = world.faults.watch('sendAgain', 'workerStandsStill');
    return () => {
      offerOutboxFaults(world);
      const sites = finish();
      if (step.action === 'runRound') return sites;
      return {
        ...sites,
        workerStandsStill:
          sites['workerStandsStill']?.filter(
            (site) => site.fired || site.placement !== 'replace'
          ) ?? [],
      };
    };
  }
);

const ACTIONS = [
  place,
  round,
  sendAgain,
  ...storeFaultActions<OutboxWorld>(() => WORKERS, LAST_STATEMENT),
  workerStandsStill,
];

const FAULTS: Readonly<Record<string, FaultSpec>> = {
  ...STORE_FAULTS,
  sendAgain: {
    fault: 'retry',
    boundary: 'device to server, over HTTP',
    level: 'ordinary',
    contract:
      'A device repeats a request whose answer it did not get, so the same event can be sent twice.',
  },
  commitAnswerIsLost: {
    fault: 'delayed-acknowledgement',
    boundary: 'worker to PostgreSQL, after the commit',
    level: 'harsh',
    contract:
      'A TCP connection can break after PostgreSQL committed and before the worker read the answer to COMMIT.',
  },
  connectionBreaks: {
    fault: 'disconnect',
    boundary: 'worker to PostgreSQL, at any statement',
    level: 'harsh',
    contract:
      'A worker can stop, or lose its connection, between two statements; PostgreSQL then rolls the open transaction back.',
  },
  workerStandsStill: {
    fault: 'latency',
    boundary: 'worker, between the lease of a delivery and its transaction',
    level: 'harsh',
    contract:
      'A worker can be suspended or starved of processor time between any two statements for longer than its lease, and goes on without knowing that another worker took over.',
  },
};

const TESTS = 'platform/outbox/outbox-harness/tests';

const OUTBOX_INVARIANTS = keptContracts(
  {
    findingsOf: ({ findings }: OutboxWorld) => findings,
    judge: judgeOutbox,
  },
  [
    {
      id: 'outbox.an-event-goes-with-its-transaction',
      rule: 'event-with-its-transaction',
      contract:
        'An event is stored exactly when the transaction that sent it was committed, and an event that was rolled back never runs.',
      timing: 'step',
      guarantee: 'transaction',
      severity: 'critical',
      scope: 'every event that anybody sent',
      evidence: 'the event and what is stored of it',
      basis: `${TESTS}/outbox.test.ts`,
      trust: 'proven',
    },
    {
      id: 'outbox.an-effect-happens-once',
      rule: 'effect-once',
      contract:
        'What a consumer writes in the transaction of its delivery is there once per event, however often workers crash or take over.',
      timing: 'step',
      guarantee: 'transaction',
      severity: 'critical',
      scope: 'effects in the same database',
      evidence: 'the event and how often it was counted',
      basis: `${TESTS}/delivery-fencing.test.ts`,
      trust: 'proven',
    },
    {
      id: 'outbox.a-failed-attempt-leaves-nothing',
      rule: 'failed-leaves-nothing',
      contract: 'An attempt that fails leaves none of its writes behind.',
      timing: 'step',
      guarantee: 'transaction',
      severity: 'high',
      scope: 'consumers that write and then fail',
      evidence: 'the event whose failed attempt was counted',
      basis: `${TESTS}/consumer-failure.test.ts`,
      trust: 'proven',
    },
    {
      id: 'outbox.nothing-runs-before-it-is-due',
      rule: 'not-before-due',
      contract: 'A consumer never sees an event before the time it is due.',
      timing: 'step',
      guarantee: 'safety',
      severity: 'medium',
      scope: 'every event',
      evidence: 'the event and how early it ran',
      basis: `${TESTS}/delivery-fencing.test.ts`,
      trust: 'proven',
    },
    {
      id: 'outbox.older-deliveries-run-first',
      rule: 'older-first',
      contract:
        'One pass runs its deliveries in the order in which they became due.',
      timing: 'step',
      guarantee: 'safety',
      severity: 'medium',
      scope: 'events that never failed, within one pass',
      evidence: 'the two events in the wrong order',
      basis: `${TESTS}/claim-order.test.ts`,
      trust: 'proven',
    },
    {
      id: 'outbox.a-pass-fails-only-because-of-a-fault',
      rule: 'known-reason',
      contract:
        'While the database can be reached, a pass ends without an error, also when a consumer fails.',
      timing: 'step',
      guarantee: 'liveness',
      severity: 'high',
      scope: 'every pass on a working connection',
      evidence: 'the error of the pass',
      basis: `${TESTS}/consumer-failure.test.ts and platform/db/storage-scenarios-harness/tests/working-connections.test.ts`,
      trust: 'proven',
    },
    {
      id: 'outbox.every-event-is-delivered',
      rule: 'every-event-delivered',
      contract:
        'Every committed event reaches every consumer once the faults are over and leases have expired.',
      timing: 'settled',
      guarantee: 'eventual',
      severity: 'critical',
      scope: 'every committed event',
      evidence: 'the event that was never delivered',
      basis: `${TESTS}/delivery-lease.test.ts`,
      trust: 'proven',
    },
    {
      id: 'outbox.a-bad-event-stops-nobody',
      rule: 'bad-event-stops-nobody',
      contract:
        'An event that always fails for one consumer keeps no other delivery from running.',
      timing: 'settled',
      guarantee: 'eventual',
      severity: 'high',
      scope: 'scenarios with an event that always fails',
      evidence: 'the event that was never delivered',
      basis: `${TESTS}/consumer-failure.test.ts`,
      trust: 'proven',
    },
  ]
);

function observeOutbox(world: OutboxWorld): Observation {
  const { args, orders, mailed, failures, tally } = world;
  return {
    engine: args.engine,
    orders: orders.size,
    mailed: mailed.size,
    failures: failures.size,
    refused: tally.refused,
    running: tally.running,
    rounds: tally.rounds,
    attempts: tally.attempts,
    faults: tally.faults,
  };
}

const WORDS: readonly unknown[] = [...KINDS, ...HOW, ...TAKEOVERS];

function isOutboxStep(step: ScenarioStep): boolean {
  const valid = acceptsStoreFault(step, WORKERS);
  if (valid !== undefined) return valid;
  const { args } = step;
  return args.every(
    (arg) =>
      WORDS.includes(arg) ||
      (typeof arg === 'number' && arg >= 0 && arg <= LAST_STATEMENT)
  );
}

const VIRTUAL_RUNTIME = defineRuntime({
  default: true,
  name: 'virtual',
  create: () => virtualTimeRuntime(),
});

export function outboxTarget(id: string, parts: OutboxParts): ScenarioTarget {
  const system = defineSystem<OutboxWorld, OutboxArgs>({
    name: id,
    args: { engine: 'postgres' },
    sample: () => gen(fc.record({ engine: fc.constantFrom(...ENGINES) })),
    runtimes: [VIRTUAL_RUNTIME],
    create: (session, args) => startOutbox(session, args, parts),
    actions: ACTIONS,
  });
  return systemTarget<OutboxWorld>({
    id,
    title: 'Outbox: workers deliver the events that transactions leave behind',
    domain: 'persistence',
    sources: [
      'platform/outbox/outbox-shared',
      'platform/sql/sql-client-shared',
    ],
    mechanisms: ['model-based', 'invariant', 'fault-injection', 'concurrency'],
    simulation:
      'Two workers share one in-memory database. One consumer writes to that database and one calls out, and both are given three attempts instead of eight.',
    system,
    accepts: isOutboxStep,
    overlapping: [
      'placeOrder',
      'runRound',
      'sendAgain',
      'connectionBreaks',
      'databaseRestarts',
    ],
    faults: FAULTS,
    watchFaults: watchOutboxFaults,
    invariants: OUTBOX_INVARIANTS,
    observe: observeOutbox,
    settle: async ({ run, surface }) => {
      surface.store.calm();
      await finishOutbox(surface, (ms) => run.advanceTime(ms));
    },
    elapse: { minMs: 500, maxMs: 8 * 60_000 },
    maxSteps: 20,
  });
}

export const OUTBOX_TARGET = outboxTarget('storage/outbox', {});
