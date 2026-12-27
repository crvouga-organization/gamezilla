import { expect, test } from 'bun:test';
import { exploreFaults } from '@platform/deterministic-scenario-shared/fault-exploration';
import type { ScenarioOutcome } from '@platform/deterministic-scenario-shared/outcome';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import type { Scenario } from '@platform/deterministic-scenario-shared/scenario';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import {
  OUTBOX_TARGET,
  outboxTarget,
} from '@platform/storage-scenarios-harness/outbox-target';
import {
  TRANSACTION_TARGET,
  transactionTarget,
} from '@platform/storage-scenarios-harness/transaction-target';
import { readSnapshot } from '@platform/storage-scenarios-harness/transaction-work';
import { withConnection, withSqliteFile } from './sqlite-file';

async function readBank(client: SqlClient) {
  const { balances, entries } = await readSnapshot(client);
  return {
    balances: [...(balances ?? [])].sort(),
    entries: entries.toSorted((a, b) => a.attempt.localeCompare(b.attempt)),
  };
}

async function readOutbox(client: SqlClient) {
  return {
    orders: await client.query(
      sql<{ id: string }>`SELECT id FROM orders ORDER BY id`
    ),
    events: await client.query(
      sql<{ id: string }>`SELECT id FROM outbox_events ORDER BY id`
    ),
    effects: await client.query(
      sql<{ event: string }>`SELECT event FROM effects ORDER BY event`
    ),
  };
}

async function record(scenario: Scenario, open: () => SqlClient) {
  const snapshots: unknown[] = [];
  const isOutbox = scenario.target === OUTBOX_TARGET.id;
  const create = isOutbox ? outboxTarget : transactionTarget;
  const target = create(scenario.target, {
    openSqlite() {
      const client = open();
      const close = client.disconnect.bind(client);
      client.disconnect = async () => {
        try {
          snapshots.push(
            await (isOutbox ? readOutbox(client) : readBank(client))
          );
        } finally {
          await close();
        }
      };
      return client;
    },
  });
  const outcome = await replayScenario(target, scenario, null);
  expect(outcome.failure).toBeNull();
  expect(snapshots).toHaveLength(1);
  return {
    scenario: outcome.scenario,
    features: outcome.features,
    snapshots,
    observed: outcome.observed,
    commands: outcome.commands,
    timeline: outcome.timeline,
    deadlines: outcome.deadlines,
    checks: outcome.checks,
    decisions: outcome.decisions.schedule,
  };
}

const deposit = (caller: number) => ({
  action: 'deposit',
  args: [{ caller, source: null, target: 'amber', amount: 4, how: 'plain' }],
});

test('reopened SQLite matches a faulted deposit replay and exposes a lost entry', async () => {
  const ledgerInsert = 4;
  const simulated = await record(
    {
      target: TRANSACTION_TARGET.id,
      seed: 38,
      fidelity: 'in-process',
      network: null,
      decisions: null,
      input: { engine: 'sqlite', callers: 2 },
      steps: [
        { action: 'statementFails', args: [ledgerInsert, 'immediate'] },
        deposit(0),
        { action: 'sendAgain', args: [{ caller: 1, back: 0, how: 'plain' }] },
      ],
    },
    () => SqlClientImplEmulatesSqlite.open()
  );
  expect(simulated.features).toContain('fired:statementFails');
  expect(simulated.features).toContain('fired:sendAgain@retry');
  const credit = { source: null, target: 'amber' };
  const settlement = { ...credit, amount: 1 };
  const expected: Awaited<ReturnType<typeof readBank>> = {
    balances: [
      ['amber', 12],
      ['birch', 6],
      ['cedar', 6],
      ['north', 6],
      ['south', 6],
    ],
    entries: [
      { ...credit, amount: 4, attempt: 'attempt-2', work: 'work-1' },
      { ...settlement, attempt: 'attempt-3', work: 'work-2' },
      { ...settlement, attempt: 'attempt-4', work: 'work-3' },
    ],
  };
  expect(simulated.snapshots).toEqual([expected]);
  await withSqliteFile(async (path) => {
    const native = await record(simulated.scenario, () =>
      SqlClientImplBunSqlite.open(path)
    );
    expect(native).toEqual(simulated);

    const checkReopened = async () => {
      const bank = await withConnection(path, readBank);
      expect(bank, 'reopened SQLite ledger').toEqual(expected);
    };
    await checkReopened();
    const loss = await withConnection(path, (db) =>
      db.run(sql`DELETE FROM entries WHERE work = 'work-1'`)
    );
    expect(loss.changes).toBe(1);
    await expect(checkReopened()).rejects.toThrow('reopened SQLite ledger');
  });
});

test('native SQLite and its simulation agree on overlapping work, restart, retry and every statement fault', async () => {
  const target = TRANSACTION_TARGET;
  const base = await replayScenario(
    target,
    {
      target: target.id,
      seed: 38,
      fidelity: 'in-process',
      network: null,
      decisions: null,
      input: { engine: 'sqlite', callers: 2 },
      steps: [
        deposit(0),
        {
          action: 'together',
          args: [[deposit(1), { action: 'readSnapshot', args: [0] }]],
        },
        { action: 'databaseRestarts', args: [] },
        { action: 'sendAgain', args: [{ caller: 0, back: 0, how: 'plain' }] },
        { action: 'reserveTogether', args: ['plain'] },
        { action: 'readSnapshot', args: [1] },
      ],
    },
    null
  );
  expect(base.failure).toBeNull();
  expect(base.features).toContain('fired:databaseRestarts');
  expect(base.features).toContain('fired:sendAgain@retry');
  const recordings: ScenarioOutcome[] = [base];
  const report = await exploreFaults({
    target,
    base,
    only: 'statementFails',
    maxReplays: 60,
    expired: () => false,
    limits: null,
    observe: (outcome) => recordings.push(outcome),
  });
  expect(report.complete).toBe(true);
  expect(report.fired).toBe(report.candidates);
  expect(report.failures).toEqual([]);
  await compare(recordings);
  expect(recordings.length).toBeGreaterThan(10);
});

async function compare(recordings: readonly ScenarioOutcome[]) {
  for (const { scenario } of recordings) {
    const simulated = await record(scenario, () =>
      SqlClientImplEmulatesSqlite.open()
    );
    const native = await record(scenario, () =>
      SqlClientImplBunSqlite.openMemory()
    );
    expect(native, JSON.stringify(scenario)).toEqual(simulated);
  }
}

test('a takeover can fail at each SQL statement while the original worker is stalled', async () => {
  const target = OUTBOX_TARGET;
  const base = await replayScenario(
    target,
    {
      target: target.id,
      seed: 38,
      fidelity: 'in-process',
      network: null,
      decisions: null,
      input: { engine: 'sqlite' },
      steps: [{ action: 'placeOrder', args: [1, 'plain', 'commit'] }],
    },
    null
  );
  expect(base.failure).toBeNull();
  const recordings = [base];
  const report = await exploreFaults({
    target,
    base,
    only: 'workerStandsStill',
    second: { only: 'statementFails' },
    deadlines: true,
    maxReplays: 250,
    expired: () => false,
    limits: null,
    observe: (outcome) => recordings.push(outcome),
  });
  expect(report.failures).toEqual([]);
  expect(report.complete).toBe(true);
  expect(report.recovered).toBe(report.candidates);
  const interrupted = recordings.filter(({ features }) =>
    features.includes('fired:statementFails')
  );
  expect(interrupted.length).toBeGreaterThan(0);
  expect(interrupted).toHaveLength(report.confirmedTimedPairs);
  for (const { timeline, features } of interrupted) {
    expect(features).toContain('fired:workerStandsStill');
    const failure = timeline.find((step) =>
      step.sites?.['statementFails']?.some(({ fired }) => fired)
    );
    expect(failure?.action).toBe('elapse');
  }
  await compare(recordings);
}, 30_000);

test('two workers agree with native SQLite across delivery lease expiry and takeover', async () => {
  const target = OUTBOX_TARGET;
  const base = await replayScenario(
    target,
    {
      target: target.id,
      seed: 38,
      fidelity: 'in-process',
      network: null,
      decisions: null,
      input: { engine: 'sqlite' },
      steps: [
        { action: 'placeOrder', args: [1, 'plain', 'commit'] },
        { action: 'runRound', args: [0] },
        { action: 'runRound', args: [1] },
      ],
    },
    null
  );
  expect(base.failure).toBeNull();
  const recordings = [base];
  const report = await exploreFaults({
    target,
    base,
    only: 'workerStandsStill',
    deadlines: true,
    maxReplays: 100,
    expired: () => false,
    limits: null,
    observe: (outcome) => recordings.push(outcome),
  });
  expect(report.complete).toBe(true);
  expect(report.fired).toBe(report.candidates);
  expect(report.failures).toEqual([]);
  expect(report.confirmedDeadlines).toBeGreaterThan(0);
  for (const side of ['before', 'at', 'after'])
    expect(
      recordings.some(({ features }) =>
        features.includes(`deadline:${side}>runRound`)
      )
    ).toBe(true);
  await compare(recordings);
}, 30_000);
