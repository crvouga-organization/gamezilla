import type { Observation } from '@platform/deterministic-scenario-shared/features';
import type { ScenarioProbe } from '@platform/deterministic-scenario-shared/system-definition';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import type {
  FaultSpec,
  ScenarioTarget,
} from '@platform/deterministic-scenario-shared/target';
import { defineRuntime } from '@platform/test-runtime-shared/define-runtime';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import { gen } from '@platform/test-runtime-shared/fast-check';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import fc from 'fast-check';
import { keptContracts } from './kept-contracts';
import type { StoreParts } from './server-store';
import { ENGINES } from './server-store';
import { STORE_FAULTS } from './store-faults';
import {
  BANK_ACTIONS,
  isBankStep,
  OVERLAPPING_BANK_ACTIONS,
  watchBankFaults,
} from './transaction-actions';
import type { Answer } from './transaction-ledger';
import { ACCOUNTS, reportBroken } from './transaction-ledger';
import type { BankArgs, BankWorld } from './transaction-world';
import { ask, judgeStore, nextWorkId, startBank } from './transaction-world';

const FAULTS: Readonly<Record<string, FaultSpec>> = {
  duplicateDeposit: {
    fault: 'message-duplication',
    boundary: 'device to two servers',
    level: 'ordinary',
    contract:
      'Two servers can receive the same request before either commits it.',
  },
  sendAgain: {
    fault: 'retry',
    boundary: 'device to server, over HTTP',
    level: 'ordinary',
    contract:
      'A device repeats a request whose answer it did not get, and any server can receive the repeat.',
  },
  ...STORE_FAULTS,
};

const CONTRACTS = 'platform/sql/sql-client-contract-harness/tests';

const BANK_INVARIANTS = keptContracts(
  { findingsOf: ({ ledger }: BankWorld) => ledger.findings, judge: judgeStore },
  [
    {
      rule: 'completely-or-not-at-all',
      timing: 'step',
      guarantee: 'transaction',
      id: 'transactions.apply-completely-or-not-at-all',
      contract:
        'The statements of a transaction take effect together or not at all.',
      scope: 'every committed state of the database',
      severity: 'critical',
      evidence: 'an account whose balance is not the sum of its entries',
      basis: `${CONTRACTS}/portable-contract.ts`,
      trust: 'proven',
    },
    {
      rule: 'acknowledged-is-kept',
      timing: 'step',
      guarantee: 'transaction',
      id: 'transactions.acknowledged-work-is-kept',
      contract:
        'Work that was acknowledged, or that somebody has read, is in every later read, also after a restart.',
      scope: 'every acknowledged or observed entry',
      severity: 'critical',
      evidence: 'the entry that is gone',
      basis: `${CONTRACTS}/portable-contract.ts`,
      trust: 'proven',
    },
    {
      rule: 'refused-leaves-nothing',
      timing: 'step',
      guarantee: 'transaction',
      id: 'transactions.refused-work-leaves-nothing',
      contract:
        'Work that was refused changes nothing, then or later: not even with the next transaction of the same connection.',
      scope: 'every work whose last answer was a refusal',
      severity: 'critical',
      evidence: 'the entry of the refused work',
      basis: `${CONTRACTS}/portable-contract.ts`,
      trust: 'proven',
    },
    {
      rule: 'applied-once',
      timing: 'step',
      guarantee: 'transaction',
      id: 'transactions.work-is-applied-once',
      contract:
        'Work is applied once, however often the client retried a conflict and however often a repeatable request was sent.',
      scope: 'every work',
      severity: 'critical',
      evidence: 'the work with several entries',
      basis: 'platform/sql/sql-client-shared/tests/conflict-retry.test.ts',
      trust: 'proven',
    },
    {
      rule: 'rule-over-rows',
      timing: 'step',
      guarantee: 'transaction',
      id: 'transactions.a-rule-over-several-rows-holds',
      contract:
        'A rule that one transaction checks over several rows holds, although other servers change those rows at the same time.',
      scope: 'the joint accounts',
      severity: 'critical',
      evidence: 'the total of the joint accounts',
      basis: `${CONTRACTS}/postgres-transaction-isolation.test.ts`,
      trust: 'proven',
    },
    {
      rule: 'readers-see-committed',
      timing: 'step',
      guarantee: 'transaction',
      id: 'transactions.readers-see-one-committed-state',
      contract:
        'A read-only transaction sees one committed state: never half of a transaction and never work that was not committed.',
      scope: 'every read by a server',
      severity: 'high',
      evidence: 'what the reader saw',
      basis: `${CONTRACTS}/postgres-transaction-isolation.test.ts`,
      trust: 'proven',
    },
    {
      rule: 'known-reason',
      timing: 'step',
      guarantee: 'transaction',
      id: 'transactions.a-refusal-has-a-known-reason',
      contract:
        'While the database can be reached, work fails only because of its own decision, a rule of the schema, a conflict or a storage error.',
      scope: 'every failed request on a working connection',
      severity: 'high',
      evidence: 'the error that the caller got',
      basis:
        'platform/db/storage-scenarios-harness/tests/working-connections.test.ts',
      trust: 'proven',
    },
    {
      rule: 'next-one-runs',
      id: 'transactions.a-failure-blocks-nothing',
      contract:
        'After the last fault every request is answered, and every server can commit again.',
      guarantee: 'liveness',
      timing: 'settled',
      scope: 'every server',
      severity: 'critical',
      evidence: 'the requests without an answer',
      basis: `${CONTRACTS}/portable-contract.ts`,
      trust: 'proven',
    },
  ]
);

function countAnswers({ ledger }: BankWorld, wanted: Answer): number {
  return [...ledger.asked.values()].filter(
    ({ answers }) => answers.at(-1)?.answer === wanted
  ).length;
}

function observeBank(world: BankWorld): Observation {
  const { args, tally } = world;
  return {
    engine: args.engine,
    callers: args.callers,
    running: tally.running,
    done: countAnswers(world, 'done'),
    refused: countAnswers(world, 'refused'),
    unclear: countAnswers(world, 'unclear'),
    retried: Math.max(0, tally.attempts - world.ledger.asked.size),
    reads: tally.reads,
    faults: tally.faults,
  };
}

const VIRTUAL_RUNTIME = defineRuntime({
  default: true,
  name: 'virtual',
  create: () => virtualTimeRuntime(),
});

const MOST_ROUNDS = 10;
const ROUND_MS = 500;

async function untilNothingRuns({
  run,
  surface,
}: ScenarioProbe<BankWorld>): Promise<void> {
  for (let round = 0; round < MOST_ROUNDS; round += 1) {
    await run.advanceTime(round === 0 ? 0 : ROUND_MS);
    if (surface.tally.running === 0) return;
  }
  reportBroken(
    surface.ledger,
    'next-one-runs',
    `${String(surface.tally.running)} requests have no answer`
  );
}

async function settleBank(probe: ScenarioProbe<BankWorld>): Promise<void> {
  const { surface } = probe;
  surface.store.calm();
  await untilNothingRuns(probe);
  for (let caller = 0; caller < surface.args.callers; caller += 1) {
    const id = nextWorkId(surface);
    ask(
      surface,
      caller,
      {
        id,
        kind: 'deposit',
        source: null,
        target: ACCOUNTS[0],
        amount: 1,
        repeatable: true,
      },
      'plain'
    );
    await untilNothingRuns(probe);
    if (surface.ledger.asked.get(id)?.answers.at(-1)?.answer !== 'done')
      reportBroken(
        surface.ledger,
        'next-one-runs',
        `server ${String(caller)} cannot commit any more`
      );
  }
  await judgeStore(surface);
}

export function transactionTarget(
  id: string,
  parts: StoreParts
): ScenarioTarget {
  const system = defineSystem<BankWorld, BankArgs>({
    name: id,
    args: { engine: 'postgres', callers: 2 },
    sample: () =>
      gen(
        fc.record({
          engine: fc.constantFrom(...ENGINES),
          callers: fc.integer({ min: 2, max: 3 }),
        })
      ),
    runtimes: [VIRTUAL_RUNTIME],
    create: (session, args) => startBank(session, args, parts),
    actions: BANK_ACTIONS,
  });
  return systemTarget<BankWorld>({
    id,
    title: 'Transactions: several servers on one database',
    domain: 'persistence',
    sources: [
      'platform/sql/sql-client-shared',
      'platform/sql/sql-client-postgres-shared',
      'platform/sql/sql-client-postgres-server',
      'platform/sql/sql-client-sqlite-shared',
    ],
    mechanisms: ['model-based', 'invariant', 'fault-injection', 'concurrency'],
    simulation:
      'PostgreSQL is an in-memory server that speaks the real protocol to the real driver, with one session per connection; its lock granularity is coarser than the real one. Connection and query timeouts are left out because the driver measures them in real time.',
    system,
    accepts: isBankStep,
    overlapping: OVERLAPPING_BANK_ACTIONS,
    faults: FAULTS,
    watchFaults: watchBankFaults,
    invariants: BANK_INVARIANTS,
    observe: observeBank,
    settle: settleBank,
    elapse: { minMs: 10, maxMs: 1_000 },
    maxSteps: 30,
  });
}

export const TRANSACTION_TARGET = transactionTarget('storage/transactions', {});
