import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import {
  combineFaults,
  directFaults,
} from '@platform/deterministic-scenario-shared/system-definition';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { gen } from '@platform/test-runtime-shared/fast-check';
import fc from 'fast-check';
import {
  acceptsStoreFault,
  LAST_STATEMENT,
  storeFaultActions,
  watchStoreFaults,
} from './store-faults';
import type { Work, WorkKind } from './transaction-ledger';
import {
  ACCOUNTS,
  JOINT_ACCOUNTS,
  OPENING_BALANCE,
} from './transaction-ledger';
import type { HowToCommit } from './transaction-work';
import type { BankWorld } from './transaction-world';
import { ask, look, nextWorkId } from './transaction-world';

const MOST_CALLERS = 3;
const MOST_MONEY = 8;
const MOST_RUNNING = 6;

const HOW = ['plain', 'early-begin', 'early-commit'] as const;

const howToCommit = fc.constantFrom<HowToCommit>(...HOW);
const amount = fc.integer({ min: 1, max: MOST_MONEY });

const callerOf = ({ args }: BankWorld) => fc.nat({ max: args.callers - 1 });
const hasRoom = ({ tally }: BankWorld): boolean => tally.running < MOST_RUNNING;

type Asked = {
  readonly caller: number;
  readonly source: string | null;
  readonly target: string | null;
  readonly amount: number;
  readonly how: HowToCommit;
};

function askedFor(kind: WorkKind, repeatable: boolean) {
  return (world: BankWorld, { caller, how, ...rest }: Asked): void =>
    ask(
      world,
      caller,
      { id: nextWorkId(world), kind, repeatable, ...rest },
      how
    );
}

const twoAccounts = fc
  .uniqueArray(fc.constantFrom<string>(...ACCOUNTS), {
    minLength: 2,
    maxLength: 2,
  })
  .map(([source = '', target = '']) => ({ source, target }));

function betweenAccounts(world: BankWorld) {
  return gen(
    fc
      .record({
        caller: callerOf(world),
        between: twoAccounts,
        amount,
        how: howToCommit,
      })
      .map(({ between, ...rest }) => ({ ...between, ...rest }))
  );
}

const transfer = defineAction({
  name: 'transfer',
  enabled: hasRoom,
  weight: 4,
  sample: betweenAccounts,
  act: askedFor('transfer', false),
});

const deposit = defineAction({
  name: 'deposit',
  enabled: hasRoom,
  weight: 3,
  sample: (world: BankWorld) =>
    gen(
      fc.record({
        caller: callerOf(world),
        source: fc.constant(null),
        target: fc.constantFrom<string>(...ACCOUNTS),
        amount,
        how: howToCommit,
      })
    ),
  act: askedFor('deposit', true),
});

const roomForTwo = ({ args, tally }: BankWorld): boolean =>
  args.callers >= 2 && tally.running <= MOST_RUNNING - 2;

const duplicateDeposit = defineAction({
  name: 'duplicateDeposit',
  enabled: roomForTwo,
  sample: () => gen(fc.tuple(amount, howToCommit)),
  act: (world: BankWorld, amount: number, how: HowToCommit) => {
    const work: Work = {
      id: nextWorkId(world),
      kind: 'deposit',
      repeatable: true,
      source: null,
      target: ACCOUNTS[0],
      amount,
    };
    world.tally.faults += 1;
    ask(world, 0, work, how);
    ask(world, 1, work, how);
  },
});

const reserveTogether = defineAction({
  name: 'reserveTogether',
  enabled: roomForTwo,
  sample: () => gen(fc.tuple(howToCommit)),
  act: (world: BankWorld, how: HowToCommit) => {
    for (const [caller, source] of JOINT_ACCOUNTS.entries())
      ask(
        world,
        caller,
        {
          id: nextWorkId(world),
          kind: 'reserve',
          repeatable: false,
          source,
          target: null,
          amount: OPENING_BALANCE + 1,
        },
        how
      );
  },
});

const reserve = defineAction({
  name: 'reserve',
  enabled: hasRoom,
  weight: 3,
  sample: (world: BankWorld) =>
    gen(
      fc.record({
        caller: callerOf(world),
        source: fc.constantFrom<string>(...JOINT_ACCOUNTS),
        target: fc.constant(null),
        amount: fc.integer({ min: 4, max: MOST_MONEY }),
        how: howToCommit,
      })
    ),
  act: askedFor('reserve', false),
});

const abandon = defineAction({
  name: 'abandon',
  enabled: hasRoom,
  weight: 2,
  sample: betweenAccounts,
  act: askedFor('abandon', false),
});

function repeatableWork({ ledger }: BankWorld): readonly Work[] {
  return [...ledger.asked.values()].flatMap(({ work }) =>
    work.repeatable ? [work] : []
  );
}

const DEPOSITS = Array.from(
  { length: MOST_MONEY },
  (_, index) => index + 1
).flatMap((amount) => HOW.map((how) => [amount, how]));

function offerRepeats(world: BankWorld) {
  if (!hasRoom(world)) return;
  for (const back of repeatableWork(world).keys())
    for (let caller = 0; caller < world.args.callers; caller++)
      for (const how of HOW)
        world.faults.visit('sendAgain', [{ caller, back, how }], false, {
          placement: 'after',
          phase: 'retry',
        });
}

export const watchBankFaults = combineFaults<BankWorld>(
  watchStoreFaults,
  directFaults((world) => ({
    duplicateDeposit: {
      choices: roomForTwo(world) && DEPOSITS,
      evidence: world.ledger.asked.size,
    },
  })),
  (world) => {
    const finish = world.faults.watch('sendAgain');
    return () => {
      offerRepeats(world);
      return finish();
    };
  }
);

const sendAgain = defineAction({
  name: 'sendAgain',
  enabled: (world: BankWorld) =>
    hasRoom(world) && repeatableWork(world).length > 0,
  weight: 3,
  sample: (world: BankWorld) =>
    gen(
      fc.record({
        caller: callerOf(world),
        back: fc.nat({ max: Math.min(2, repeatableWork(world).length - 1) }),
        how: howToCommit,
      })
    ),
  act: (
    world: BankWorld,
    {
      caller,
      back,
      how,
    }: {
      readonly caller: number;
      readonly back: number;
      readonly how: HowToCommit;
    }
  ) => {
    const work = repeatableWork(world).at(-1 - back);
    if (work === undefined) return;
    ask(world, caller, work, how);
    world.faults.visit('sendAgain', [{ caller, back, how }], true, {
      phase: 'retry',
    });
  },
});

const readSnapshot = defineAction({
  name: 'readSnapshot',
  enabled: hasRoom,
  weight: 2,
  sample: (world: BankWorld) => gen(fc.tuple(callerOf(world))),
  act: (world: BankWorld, caller: number) => look(world, caller, 'snapshot'),
});

const readPlainly = defineAction({
  name: 'readPlainly',
  enabled: hasRoom,
  weight: 2,
  sample: (world: BankWorld) => gen(fc.tuple(callerOf(world))),
  act: (world: BankWorld, caller: number) => look(world, caller, 'plain'),
});

const DECLARED: Readonly<Record<string, readonly unknown[]>> = {
  source: [...ACCOUNTS, ...JOINT_ACCOUNTS, null],
  target: [...ACCOUNTS, null],
  how: HOW,
};

export function isBankStep(step: ScenarioStep): boolean {
  const valid = acceptsStoreFault(step, MOST_CALLERS);
  if (valid !== undefined) return valid;
  const [first] = step.args;
  if (typeof first === 'number') return first >= 0 && first <= LAST_STATEMENT;
  if (typeof first !== 'object' || first === null) return true;
  return Object.entries(first).every(([field, value]) => {
    if (field === 'caller')
      return Number(value) >= 0 && Number(value) < MOST_CALLERS;
    if (field === 'amount')
      return Number(value) >= 1 && Number(value) <= MOST_MONEY;
    return DECLARED[field]?.includes(value) ?? true;
  });
}

export const BANK_ACTIONS = [
  transfer,
  deposit,
  duplicateDeposit,
  reserve,
  reserveTogether,
  abandon,
  sendAgain,
  readSnapshot,
  readPlainly,
  ...storeFaultActions<BankWorld>(({ args }) => args.callers, LAST_STATEMENT),
];

export const OVERLAPPING_BANK_ACTIONS = [
  'transfer',
  'deposit',
  'reserve',
  'abandon',
  'sendAgain',
  'readSnapshot',
  'readPlainly',
  'connectionBreaks',
  'databaseRestarts',
] as const;
