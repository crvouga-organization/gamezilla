import { expect, test } from 'bun:test';
import { exploreFaults } from '@platform/deterministic-scenario-shared/fault-exploration';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import { deviceTarget } from '../src/targets';

const target = deviceTarget();
const open = { action: 'openTab', args: [0, 2_000] };
const openAnother = { action: 'openTab', args: [1, 2_000] };
const signIn = { action: 'signIn', args: [0, 2_000] };

async function play(steps: readonly ScenarioStep[], engine = 'chromium') {
  const result = await replayScenario(
    target,
    {
      target: target.id,
      seed: 1,
      fidelity: 'in-process',
      decisions: null,
      network: null,
      input: { tabs: 0, engine, refusesStorage: false },
      steps,
    },
    null
  );
  expect(result.failure).toBeNull();
  return result;
}

test('the device sweep offers and fires every fault at an eligible boundary', async () => {
  const kill = { action: 'killTab', args: [0, 5] };
  const base = await play([open, openAnother, signIn, kill]);
  const faults = target.actions
    .filter(({ fault }) => fault !== null)
    .map(({ name }) => name)
    .sort();
  for (const { sites } of base.timeline)
    expect(Object.keys(sites ?? {}).sort()).toEqual(faults);
  const report = await exploreFaults({
    target,
    base,
    maxReplays: 50,
    limits: null,
    expired: () => false,
  });
  expect(report.complete).toBe(true);
  expect(report.failures).toEqual([]);
  expect(Object.keys(report.byFault).sort()).toEqual(faults);
  for (const { fired, candidates } of Object.values(report.byFault)) {
    expect(fired).toBeGreaterThan(0);
    expect(fired).toBe(candidates);
  }
});

test('a canceled freeze and a cleared limit never fire', async () => {
  const { timeline } = await play(
    [
      { action: 'areaIsEvicted', args: [0] },
      open,
      { action: 'freezeTab', args: [0, 500] },
      { action: 'returnToTab', args: [0, 2_000] },
      { action: 'areaIsFull', args: [0, 0] },
      { action: 'areaHasRoom', args: [0] },
      signIn,
    ],
    'firefox'
  );
  for (const { sites } of timeline) {
    expect(sites?.['stopTimers']).toEqual([]);
    expect(
      Object.values(sites ?? {})
        .flat()
        .some(({ fired }) => fired)
    ).toBe(false);
  }
});

test('a delayed timer stop and a refused write carry the original arguments', async () => {
  const { timeline } = await play([
    open,
    { action: 'stopTimers', args: [0, 500] },
    { action: 'elapse', args: [1_000] },
    { action: 'returnToTab', args: [0, 100] },
    { action: 'areaIsFull', args: [5, 3] },
    signIn,
  ]);
  const fired = [];
  for (const { action, sites } of timeline)
    for (const [name, entries] of Object.entries(sites ?? {}))
      for (const site of entries.filter((entry) => entry.fired))
        fired.push([action, name, site.args]);
  expect(fired).toEqual([
    ['elapse', 'stopTimers', [0, 500]],
    ['signIn', 'areaIsFull', [5, 3]],
  ]);
});
