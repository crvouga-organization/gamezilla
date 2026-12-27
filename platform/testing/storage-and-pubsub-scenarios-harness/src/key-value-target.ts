import type { Observation } from '@platform/deterministic-scenario-shared/features';
import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import type { ScenarioProbe } from '@platform/deterministic-scenario-shared/system-definition';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import {
  breakRule,
  keptContracts,
} from '@platform/storage-scenarios-harness/kept-contracts';
import { ENGINES } from '@platform/storage-scenarios-harness/server-store';
import {
  acceptsStoreFault,
  LAST_STATEMENT,
  STORE_FAULTS,
  storeFaultActions,
  watchStoreFaults,
} from '@platform/storage-scenarios-harness/store-faults';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { defineRuntime } from '@platform/test-runtime-shared/define-runtime';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import { gen } from '@platform/test-runtime-shared/fast-check';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import fc from 'fast-check';
import type { ShelfArgs, ShelfParts, ShelfWorld } from './key-value-world';
import {
  append,
  judgeShelf,
  put,
  putTogether,
  read,
  remove,
  startShelf,
} from './key-value-world';
import { SHELVES } from './shelf-ledger';

const MOST_RUNNING = 6;

const hasRoom = ({ tally }: ShelfWorld): boolean =>
  tally.running < MOST_RUNNING;
const callerOf = ({ args }: ShelfWorld) => fc.nat({ max: args.callers - 1 });
const shelf = fc.nat({ max: SHELVES.length - 1 });
const twoShelves = fc.constantFrom([0, 1], [1, 2], [2, 0]);

const onOneShelf = (world: ShelfWorld) => gen(fc.tuple(callerOf(world), shelf));
const onTwoShelves = (world: ShelfWorld) =>
  gen(fc.tuple(callerOf(world), twoShelves));

const SHELF_ACTIONS = [
  defineAction({
    name: 'put',
    enabled: hasRoom,
    weight: 5,
    sample: onOneShelf,
    act: put,
  }),
  defineAction({
    name: 'remove',
    enabled: hasRoom,
    weight: 2,
    sample: onOneShelf,
    act: remove,
  }),
  defineAction({
    name: 'read',
    enabled: hasRoom,
    weight: 3,
    sample: onOneShelf,
    act: read,
  }),
  defineAction({
    name: 'putTogether',
    enabled: hasRoom,
    weight: 3,
    sample: onTwoShelves,
    act: (world: ShelfWorld, caller: number, shelves: readonly number[]) =>
      putTogether(world, caller, shelves, 'commit'),
  }),
  defineAction({
    name: 'giveUp',
    enabled: hasRoom,
    weight: 2,
    sample: onTwoShelves,
    act: (world: ShelfWorld, caller: number, shelves: readonly number[]) =>
      putTogether(world, caller, shelves, 'give-up'),
  }),
  defineAction({
    name: 'append',
    enabled: hasRoom,
    weight: 4,
    sample: (world: ShelfWorld) => gen(fc.tuple(callerOf(world))),
    act: append,
  }),
  ...storeFaultActions<ShelfWorld>(({ args }) => args.callers, LAST_STATEMENT),
];

function isIndex(value: unknown): boolean {
  return Number.isInteger(value) && Number(value) >= 0 && Number(value) <= 2;
}

function isPlace(value: unknown): boolean {
  if (!Array.isArray(value)) return isIndex(value);
  return value.length === 2 && value[0] !== value[1] && value.every(isIndex);
}

function isShelfStep(step: ScenarioStep): boolean {
  return acceptsStoreFault(step, 3) ?? step.args.every(isPlace);
}

const CONTRACT = 'platform/kv/kv-shared/src/kv-contract.ts';
const TRANSACTIONS =
  'platform/sql/sql-client-contract-harness/tests/portable-contract.ts';

const SHELF_INVARIANTS = keptContracts(
  {
    findingsOf: ({ ledger }: ShelfWorld) => ledger.findings,
    judge: judgeShelf,
  },
  [
    {
      rule: 'whole',
      timing: 'step',
      guarantee: 'transaction',
      id: 'key-value.a-transaction-shows-all-its-keys',
      contract:
        'What one transaction writes under several keys appears together: nobody finds it under one key and something older under the other.',
      scope: 'every committed state after a transaction over two keys',
      severity: 'critical',
      evidence: 'the key that still has the older value',
      basis: TRANSACTIONS,
      trust: 'proven',
    },
    {
      rule: 'refused',
      timing: 'step',
      guarantee: 'transaction',
      id: 'key-value.a-refused-write-leaves-nothing',
      contract:
        'A write that was refused and a transaction that gave up are never visible under any key.',
      scope: 'every refused write',
      severity: 'critical',
      evidence: 'the key and the refused value',
      basis: TRANSACTIONS,
      trust: 'proven',
    },
    {
      rule: 'current',
      timing: 'step',
      guarantee: 'safety',
      id: 'key-value.a-key-holds-its-newest-value',
      contract:
        'A key holds the newest acknowledged value, or one written at the same time: never an older one, also after a restart, and never one that nobody wrote.',
      scope: 'every committed state and every answer to a reader',
      severity: 'critical',
      evidence: 'the key and the value it answered',
      basis: CONTRACT,
      trust: 'proven',
    },
    {
      rule: 'kept-updates',
      timing: 'step',
      guarantee: 'transaction',
      id: 'key-value.no-update-is-lost',
      contract:
        'A transaction that derives a value from the one it read builds on the newest value, so no acknowledged update of another caller disappears or happens twice.',
      scope: 'the journal that every caller appends to',
      severity: 'critical',
      evidence: 'the entries that are gone',
      basis:
        'platform/sql/sql-client-contract-harness/tests/postgres-transaction-isolation.test.ts',
      trust: 'proven',
    },
    {
      rule: 'accepted',
      timing: 'step',
      guarantee: 'safety',
      id: 'key-value.callers-do-not-refuse-each-other',
      contract:
        'While the store works, a write replaces whatever is there: it does not fail because another caller wrote the same key at the same time.',
      scope: 'every request on a working connection',
      severity: 'high',
      evidence: 'the error that the caller got',
      basis: CONTRACT,
      trust: 'proven',
    },
    {
      rule: 'answered',
      timing: 'settled',
      guarantee: 'liveness',
      id: 'key-value.a-failure-blocks-nobody',
      contract:
        'After the last fault every request is answered, and every caller can write and read again.',
      scope: 'every caller',
      severity: 'critical',
      evidence: 'the requests without an answer',
      basis: TRANSACTIONS,
      trust: 'proven',
    },
  ]
);

function observeShelf({ args, tally, ledger }: ShelfWorld): Observation {
  return {
    engine: args.engine,
    callers: args.callers,
    running: tally.running,
    ...tally.answers,
    reads: tally.reads,
    faults: tally.faults,
    journal: ledger.journal.length,
  };
}

const MOST_ROUNDS = 10;
const ROUND_MS = 500;

async function untilNothingRuns({
  run,
  surface: { tally, ledger },
}: ScenarioProbe<ShelfWorld>): Promise<void> {
  for (let round = 0; round < MOST_ROUNDS; round += 1) {
    await run.advanceTime(round === 0 ? 0 : ROUND_MS);
    if (tally.running === 0) return;
  }
  breakRule(
    ledger.findings,
    'answered',
    `${String(tally.running)} requests have no answer`
  );
}

async function settleShelf(probe: ScenarioProbe<ShelfWorld>): Promise<void> {
  const { surface } = probe;
  const { tally, ledger, store, args } = surface;
  store.calm();
  await untilNothingRuns(probe);
  for (let caller = 0; caller < args.callers; caller += 1) {
    const before = tally.answers.done;
    put(surface, caller, 0);
    await untilNothingRuns(probe);
    read(surface, caller, 0);
    append(surface, caller);
    await untilNothingRuns(probe);
    if (tally.answers.done !== before + 3)
      breakRule(
        ledger.findings,
        'answered',
        `caller ${String(caller)} cannot use the store any more`
      );
  }
  await judgeShelf(surface);
}

export function keyValueTarget(id: string, parts: ShelfParts): ScenarioTarget {
  const system = defineSystem<ShelfWorld, ShelfArgs>({
    name: id,
    args: { engine: 'postgres', callers: 2 },
    sample: () =>
      gen(
        fc.record({
          engine: fc.constantFrom(...ENGINES),
          callers: fc.integer({ min: 2, max: 3 }),
        })
      ),
    runtimes: [
      defineRuntime({
        default: true,
        name: 'virtual',
        create: () => virtualTimeRuntime(),
      }),
    ],
    create: (session, args) => startShelf(session, args, parts),
    actions: SHELF_ACTIONS,
  });
  return systemTarget<ShelfWorld>({
    id,
    title: 'Key-value store: several callers on one table',
    domain: 'persistence',
    sources: [
      'platform/kv/kv-shared',
      'platform/kv/kv-postgres-shared',
      'platform/sql/sql-client-shared',
    ],
    mechanisms: ['model-based', 'invariant', 'fault-injection', 'concurrency'],
    simulation:
      'PostgreSQL is an in-memory server that speaks the real protocol to the real driver, with one session per connection; SQLite runs in memory. Where two serializable transactions create the same key, the in-memory server reports a duplicate key instead of the conflict (40001) of the real one, so a transaction may fail with either. The store has no expiry and no separate compare-and-set, so both are left out; reading and writing in one transaction stands for the latter.',
    system,
    accepts: isShelfStep,
    overlapping: [
      'put',
      'remove',
      'read',
      'putTogether',
      'giveUp',
      'append',
      'connectionBreaks',
      'databaseRestarts',
    ],
    faults: STORE_FAULTS,
    watchFaults: watchStoreFaults,
    invariants: SHELF_INVARIANTS,
    observe: observeShelf,
    settle: settleShelf,
    elapse: { minMs: 10, maxMs: 1_000 },
    maxSteps: 30,
  });
}

export const KEY_VALUE_TARGET = keyValueTarget('infrastructure/key-value', {});
