import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { gen } from '@platform/test-runtime-shared/fast-check';
import fc from 'fast-check';
import { LAST_STATEMENT, storeFaultActions } from './store-faults';
import type { Work, WorkKind } from './transaction-ledger';
import { ACCOUNTS, JOINT_ACCOUNTS } from './transaction-ledger';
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
    if (work !== undefined) ask(world, caller, work, how);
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

export function isBankStep({ args: [first] }: ScenarioStep): boolean {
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
  reserve,
  abandon,
  sendAgain,
  readSnapshot,
  readPlainly,
  ...storeFaultActions<BankWorld>(),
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
