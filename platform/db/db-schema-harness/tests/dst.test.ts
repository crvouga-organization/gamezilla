import { describe, expect, test } from 'bun:test';
import { RECONCILE_TARGET } from '@platform/db-schema-harness/reconcile-world';
import type { WorldArgs } from '@platform/db-schema-harness/reconcile-world-model';
import { buildChain } from '@platform/db-schema-harness/schema-chain';
import { exploreWithinBounds } from '@platform/exploratory-testing-shared/bounded-exploration';
import { assertJsonValue } from '@platform/test-runtime-shared/json';
import fc from 'fast-check';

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
          batches: 2,
          scenariosPerBatch: 10,
          strategies: ['stateful'],
        }
      );
      expect({ engine, problems }).toEqual({ engine, problems: [] });
      expect(tally.applied).toBeGreaterThanOrEqual(6 * 24);
      for (const fault of ['fail', 'lose-connection', 'ambiguous-commit'])
        expect(tally.features.has(`state:fault=${fault}`)).toBe(true);
      expect(Object.keys(tally.checks)).toHaveLength(8);
      for (const checked of Object.values(tally.checks))
        expect(checked).toBe(tally.applied);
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
