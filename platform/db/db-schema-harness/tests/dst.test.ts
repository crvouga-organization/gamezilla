import { describe, expect, test } from 'bun:test';
import {
  attemptReconcile,
  openWorld,
  RECONCILE_TARGET,
} from '@platform/db-schema-harness/reconcile-world';
import type { WorldArgs } from '@platform/db-schema-harness/reconcile-world-model';
import { buildChain } from '@platform/db-schema-harness/schema-chain';
import { exploreFaults } from '@platform/deterministic-scenario-shared/fault-exploration';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import { exploreWithinBounds } from '@platform/exploratory-testing-shared/bounded-exploration';
import { assertJsonValue } from '@platform/test-runtime-shared/json';
import fc from 'fast-check';

describe('distinguishing injected failures from unexpected errors', () => {
  test('an armed fault cannot hide an unrelated database failure', async () => {
    const world = await openWorld({ engine: 'sqlite', mutations: [] });
    try {
      const client = {
        ...world.client,
        transaction: async () => {
          throw new Error('unexpected transaction failure');
        },
      };
      await expect(
        attemptReconcile({ ...world, client }, 0, { kind: 'ambiguous-commit' })
      ).rejects.toThrow('unexpected transaction failure');
      await attemptReconcile(world, 0, { kind: 'fail', at: 999 });
      expect(world.newestInterrupted).toBeNull();
      expect(world.outcome).toMatchObject({
        failed: false,
        fault: { kind: 'none' },
      });
    } finally {
      await world.dispose();
    }
  });

  test('a cleanup failure after injection is still unexpected', async () => {
    const world = await openWorld({ engine: 'sqlite', mutations: [] });
    try {
      const client = {
        ...world.client,
        transaction: async () => {
          try {
            world.controller.before('BEGIN');
          } catch {
            throw new Error('cleanup failed');
          }
          throw new Error('the fault did not fire');
        },
      };
      await expect(
        attemptReconcile({ ...world, client }, 0, { kind: 'fail', at: 1 })
      ).rejects.toThrow('cleanup failed');
    } finally {
      await world.dispose();
    }
  });
});

test('an older PostgreSQL build may refuse columns left by an ambiguous commit', async () => {
  const world = await openWorld({
    engine: 'postgres',
    mutations: [
      { kind: 'addColumn', table: 0, type: 'text', backfilled: false },
    ],
  });
  try {
    await attemptReconcile(world, 1, { kind: 'ambiguous-commit' });
    expect(world.outcome).toMatchObject({
      failed: true,
      committed: true,
      fault: { kind: 'ambiguous-commit' },
    });
    await attemptReconcile(world, 0, { kind: 'none' });
    expect(world.outcome).toMatchObject({
      failed: true,
      committed: false,
      fault: { kind: 'none' },
    });
    await attemptReconcile(world, 1, { kind: 'none' });
    expect(world.outcome?.failed).toBe(false);
  } finally {
    await world.dispose();
  }
});

test.each(['sqlite', 'postgres'] as const)(
  '%s checks recovery when a fault interrupts the last schema change',
  async (engine) => {
    const target = RECONCILE_TARGET;
    for (const action of [
      'failReconcileStatement',
      'dropReconcileConnection',
      'loseReconcileCommitAnswer',
    ]) {
      const outcome = await replayScenario(
        target,
        {
          target: target.id,
          fidelity: 'in-process',
          seed: 123,
          input: {
            engine,
            mutations: [
              {
                kind: 'addColumn',
                table: 0,
                type: 'integer',
                backfilled: true,
              },
              { kind: 'addIndex', table: 0, column: 1 },
              { kind: 'addTable', unique: true },
            ],
          },
          network: null,
          decisions: null,
          steps: [
            { action: 'reconcile', args: [0, { kind: 'none' }] },
            { action: 'deploy', args: [0] },
            { action: 'write', args: [0] },
            { action, args: [3, 1] },
          ],
        },
        null
      );
      expect(outcome.failure).toBeNull();
      expect(outcome.timeline.at(-1)?.sites?.[action]?.[0]?.fired).toBe(true);
      expect(outcome.observed).toMatchObject({ failed: true, rows: 1 });
      expect(outcome.checks['reconcile.retryRestoresSchemaAndRows']).toBe(1);
    }
  }
);

describe('production reconcilers under deterministic simulation', () => {
  test('postgres and sqlite hold every safety property across faults, rollbacks and mixed versions', async () => {
    for (const engine of ['postgres', 'sqlite'] as const) {
      const inputs = fc.constant(
        assertJsonValue({
          engine,
          mutations: [
            { kind: 'addColumn', table: 0, type: 'integer', backfilled: true },
            { kind: 'addTable', unique: true },
            { kind: 'retireColumn', table: 0, column: 0 },
            { kind: 'addIndex', table: 1, column: 0 },
            { kind: 'addColumn', table: 1, type: 'text', backfilled: false },
          ],
        } satisfies WorldArgs)
      );
      const { problems, tally } = await exploreWithinBounds(
        { ...RECONCILE_TARGET, inputs },
        {
          seed: '20260101',
          batches: 6,
          scenariosPerBatch: 5,
          strategies: ['stateful', 'faults'],
        }
      );
      expect({ engine, problems }).toEqual({ engine, problems: [] });
      expect(tally.strategies['stateful']).toBeGreaterThan(0);
      expect(tally.sweptSteps).toBeGreaterThan(0);
      expect(tally.applied).toBeGreaterThanOrEqual(6 * 24);
      for (const fault of ['fail', 'lose-connection', 'ambiguous-commit'])
        expect(tally.features.has(`state:fault=${fault}`)).toBe(true);
      const { 'reconcile.retryRestoresSchemaAndRows': settled, ...safety } =
        tally.checks;
      expect(settled).toBe(
        tally.scenarios + tally.faultSearch.explored - tally.faultSearch.skipped
      );
      expect(Object.keys(safety)).toHaveLength(8);
      for (const checked of Object.values(safety))
        expect(checked).toBe(tally.applied + tally.sweptSteps);
    }
  }, 120_000);
});

test('retiring a unique key preserves the old version and stops declaring its index', () => {
  const chain = buildChain([
    { kind: 'addTable', unique: true },
    { kind: 'addColumn', table: 1, type: 'integer', backfilled: false },
    { kind: 'retireColumn', table: 1, column: 0 },
  ]);
  expect(chain[2]?.tables[1]?.uniques).toEqual(['c1']);
  expect(chain[3]?.tables[1]).toMatchObject({
    uniques: [],
    retired: [{ name: 'c1' }],
    columns: [{ name: 'c2' }],
  });
});

test.each(['sqlite', 'postgres'] as const)(
  '%s can interrupt each observed statement and commit without losing the retry',
  async (engine) => {
    const target = RECONCILE_TARGET;
    const mutations = Array.from({ length: 8 }, () => ({
      kind: 'addTable',
      unique: true,
    }));
    const step = {
      action: 'reconcile',
      args: [mutations.length, { kind: 'none' }],
    };
    const base = await replayScenario(
      target,
      {
        target: target.id,
        fidelity: 'in-process',
        seed: 123,
        input: { engine, mutations },
        network: null,
        decisions: null,
        steps: [step, step],
      },
      null
    );
    expect(base.failure).toBeNull();
    const statements = base.timeline.flatMap(
      (entry) => entry.sites?.['failReconcileStatement'] ?? []
    );
    const commits = base.timeline.flatMap(
      (entry) => entry.sites?.['loseReconcileCommitAnswer'] ?? []
    );
    expect(statements.length).toBeGreaterThan(0);
    expect(commits.length).toBeGreaterThan(0);
    const report = await exploreFaults({
      target,
      base,
      maxReplays: 500,
      limits: null,
      expired: () => false,
      observe: (outcome) => {
        expect(outcome.scenario.steps).toHaveLength(2);
        expect(
          outcome.scenario.steps.filter((s) => s.action === 'reconcile')
        ).toEqual([step]);
      },
    });
    expect(report.failures.map((o) => o.failure)).toEqual([]);
    expect(report.candidates).toBe(2 * statements.length + commits.length);
    expect(report.fired).toBe(report.candidates);
  },
  120_000
);
