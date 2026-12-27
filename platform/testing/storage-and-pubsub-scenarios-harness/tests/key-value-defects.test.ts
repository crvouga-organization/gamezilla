import { expect, test } from 'bun:test';
import { exploreFaults } from '@platform/deterministic-scenario-shared/fault-exploration';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import {
  ENGINES,
  type Engine,
} from '@platform/storage-scenarios-harness/server-store';
import { KEY_VALUE_TARGET } from '../src/key-value-target';
import { KEY_VALUE_DEFECTS } from './key-value-defects';

knownDefectSuite(KEY_VALUE_DEFECTS, {
  ...DEFECT_SEARCH,
  minimizingReplays: 12,
});

async function play(engine: Engine, ...steps: ScenarioStep[]) {
  const target = KEY_VALUE_TARGET;
  const result = await replayScenario(
    target,
    {
      target: target.id,
      seed: 8,
      input: { engine, callers: 2 },
      fidelity: 'in-process',
      network: null,
      decisions: null,
      steps,
    },
    null
  );
  expect(result.failure).toBeNull();
  const faults = target.actions
    .filter(({ fault }) => fault !== null)
    .map(({ name }) => name)
    .sort();
  for (const { sites } of result.timeline)
    expect(Object.keys(sites ?? {}).sort()).toEqual(faults);
  return result;
}

test.each(ENGINES)(
  'all eligible %s key-value injections fire',
  async (engine) => {
    const target = KEY_VALUE_TARGET;
    const base = await play(engine, {
      action: 'putTogether',
      args: [1, [0, 1]],
    });
    const report = await exploreFaults({
      target,
      base,
      maxReplays: 40,
      expired: () => false,
      limits: null,
    });
    expect(report.failures.map((o) => o.failure)).toEqual([]);
    expect(report.complete).toBe(true);
    expect(report.fired).toBe(report.candidates);
    expect(Object.keys(report.byFault).sort()).toEqual(
      engine === 'sqlite'
        ? ['databaseRestarts', 'statementFails']
        : [
            'commitAnswerIsLost',
            'commitIsRefused',
            'connectionBreaks',
            'databaseRestarts',
          ]
    );
  }
);

test('a rollback and a plain read consume neither PostgreSQL commit fault', async () => {
  const { timeline } = await play(
    'postgres',
    { action: 'commitAnswerIsLost', args: [1] },
    { action: 'commitIsRefused', args: [] },
    { action: 'giveUp', args: [1, [0, 1]] },
    { action: 'read', args: [1, 0] }
  );
  for (const { sites } of timeline) {
    expect(sites?.['commitAnswerIsLost']).toEqual([]);
    expect(sites?.['commitIsRefused']).toEqual([]);
  }
});

test('the SQLite statement number and timing survive across steps', async () => {
  const { timeline } = await play(
    'sqlite',
    { action: 'statementFails', args: [2, 'immediate'] },
    { action: 'put', args: [0, 1] },
    { action: 'read', args: [0, 1] },
    { action: 'statementFails', args: [1] },
    { action: 'read', args: [0, 1] }
  );
  expect(
    timeline.map(({ sites }) =>
      sites?.['statementFails']
        ?.filter((site) => site.fired)
        .map((site) => site.args)
    )
  ).toEqual([[], [], [[2, 'immediate']], [], [[1]]]);
});
