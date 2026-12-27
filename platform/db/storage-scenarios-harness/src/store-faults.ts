import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import type { FaultSpec } from '@platform/deterministic-scenario-shared/target';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { gen } from '@platform/test-runtime-shared/fast-check';
import fc from 'fast-check';
import { acceptsCatalogFault } from './catalog-store';
import type { Schedule } from './postgres-cluster';
import type { Store } from './server-store';

export const LAST_STATEMENT = 8;

type BusyWorld = {
  readonly schedule: Schedule;
  readonly tally: { running: number; faults: number };
};

type StoreWorld = BusyWorld & {
  readonly store: Store;
};

export function inBackground(
  { schedule, tally }: BusyWorld,
  body: () => Promise<void>
): void {
  tally.running += 1;
  schedule(() => {
    void body().finally(() => {
      tally.running -= 1;
    });
  });
}

function strike({ schedule, tally }: BusyWorld, fault: () => void): void {
  tally.faults += 1;
  schedule(fault);
}

export const STORE_FAULTS: Readonly<Record<string, FaultSpec>> = {
  commitAnswerIsLost: {
    fault: 'delayed-acknowledgement',
    boundary: 'server to PostgreSQL, after the commit',
    level: 'harsh',
    contract:
      'A TCP connection can break after PostgreSQL committed and before the server read the answer to COMMIT.',
  },
  commitIsRefused: {
    fault: 'transaction-failure',
    boundary: 'PostgreSQL, at the commit',
    level: 'ordinary',
    contract:
      'PostgreSQL can refuse any SERIALIZABLE transaction at COMMIT with SQLSTATE 40001 and expects the client to repeat it.',
  },
  connectionBreaks: {
    fault: 'disconnect',
    boundary: 'server to PostgreSQL, at any statement',
    level: 'harsh',
    contract:
      'A TCP connection to the database can break at any moment; PostgreSQL then rolls the open transaction back.',
  },
  statementFails: {
    fault: 'persistence-failure',
    boundary: 'SQLite to the storage of the device',
    level: 'harsh',
    contract:
      'SQLite reports SQLITE_IOERR when the storage of the device fails; the transaction can then be rolled back.',
  },
  databaseRestarts: {
    fault: 'process-restart',
    boundary: 'the database process, or the app on the device',
    level: 'harsh',
    contract:
      'A database process or an app can stop at any moment; what was committed is still there when it starts again.',
  },
};

function isStatementFault({ args }: ScenarioStep): boolean {
  const [at] = args;
  return (
    typeof at === 'number' &&
    Number.isSafeInteger(at) &&
    at > 0 &&
    (args.length === 1 || (args.length === 2 && args[1] === 'immediate'))
  );
}

export function watchStoreFaults(
  { store }: StoreWorld,
  _step: ScenarioStep,
  initial: boolean
) {
  return store.watchFaults(initial);
}

function isCaller(value: unknown, callers: number): boolean {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 0 &&
    value < callers
  );
}

function isLater(at: unknown): boolean {
  return typeof at === 'number' && Number.isSafeInteger(at) && at > 1;
}

export function acceptsStoreFault(
  step: ScenarioStep,
  callers: number
): boolean | undefined {
  const { action, args } = step;
  if (action === 'statementFails') return isStatementFault(step);
  const [first] = args;
  if (action === 'commitIsRefused')
    return args.length === 0 || (args.length === 1 && isLater(first));
  if (action === 'connectionBreaks')
    return args.length === 1 && isCaller(first, callers);
  if (action === 'databaseRestarts' || action === 'commitAnswerIsLost')
    return acceptsCatalogFault(step, callers);
  return undefined;
}

export function storeFaultActions<W extends StoreWorld>(
  callers: (world: W) => number,
  lastStatement: number
) {
  const caller = (world: W) =>
    gen(fc.tuple(fc.nat({ max: callers(world) - 1 })));
  return [
    defineAction<W, [number, number?]>({
      name: 'commitAnswerIsLost',
      enabled: ({ store }: W) => store.loseNextCommitAnswerOf !== null,
      sample: caller,
      act: (world, caller, at) =>
        strike(world, () => world.store.loseNextCommitAnswerOf?.(caller, at)),
    }),
    defineAction<W, [number?]>({
      name: 'commitIsRefused',
      enabled: ({ store }: W) => store.refuseNextCommit !== null,
      act: (world, at) =>
        strike(world, () => world.store.refuseNextCommit?.(at)),
    }),
    defineAction({
      name: 'connectionBreaks',
      enabled: ({ store }: W) => store.breakConnection !== null,
      sample: caller,
      act: (world: W, at: number) =>
        strike(world, () => world.store.breakConnection?.(at)),
    }),
    defineAction<W, [number, 'immediate'?]>({
      name: 'statementFails',
      enabled: ({ store }) => store.failStatement !== null,
      sample: () => gen(fc.tuple(fc.integer({ min: 1, max: lastStatement }))),
      act: (world, at, timing) => {
        if (timing === undefined)
          return strike(world, () => world.store.failStatement?.(at));
        world.tally.faults++;
        world.store.failStatement?.(at, timing);
      },
    }),
    defineAction({
      name: 'databaseRestarts',
      act: (world: W) => {
        world.tally.faults += 1;
        inBackground(world, () => world.store.restart());
      },
    }),
  ];
}
