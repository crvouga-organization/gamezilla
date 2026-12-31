import { expect, test } from 'bun:test';
import { exploreFaults } from '@platform/deterministic-scenario-shared/fault-exploration';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import { BROWSER_DATABASE_TARGETS } from '../src/targets';

const open = { action: 'openTab', args: [0, 2_000] };
const openAnother = { action: 'openTab', args: [1, 2_000] };
const kill = { action: 'killTab', args: [0, 5] };
const save = { action: 'save', args: [0, 2_000] };

async function play(target: ScenarioTarget, steps: readonly ScenarioStep[]) {
  const result = await replayScenario(
    target,
    {
      target: target.id,
      seed: 1,
      fidelity: 'in-process',
      decisions: null,
      network: null,
      input: { tabs: 0, announcesFreezing: true, announcesClosing: true },
      steps,
    },
    null
  );
  expect(result.failure).toBeNull();
  return result;
}

for (const target of BROWSER_DATABASE_TARGETS.filter(
  ({ system }) => system === 'browser-database'
)) {
  const faults = target.actions
    .filter(({ fault }) => fault !== null)
    .map(({ name }) => name)
    .sort();

  test(`${target.id} offers and fires every catalogued browser fault`, async () => {
    const base = await play(target, [open, openAnother, save, kill]);
    for (const { sites } of base.timeline)
      expect(Object.keys(sites ?? {}).sort()).toEqual(faults);
    const report = await exploreFaults({
      target,
      base,
      maxReplays: 150,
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
  }, 30_000);

  test(`${target.id} reports the original arguments only on consumption`, async () => {
    const load = target.id.endsWith('shared-worker')
      ? 'sharedWorkerFailsToLoad'
      : 'databaseWorkerFailsToLoad';
    const { timeline } = await play(target, [
      { action: load, args: [2] },
      { action: 'handlesLinger', args: [3, 400] },
      { action: 'storageIsFull', args: [1, 0] },
      { action: 'storageHasRoom', args: [0] },
      open,
      save,
      kill,
    ]);
    const fired = [];
    for (const { action, sites } of timeline)
      for (const [name, entries] of Object.entries(sites ?? {}))
        for (const site of entries.filter((entry) => entry.fired))
          fired.push([action, name, site.args]);
    expect(fired).toEqual([
      ['openTab', load, [2]],
      ['killTab', 'handlesLinger', [3, 400]],
      ['killTab', 'killTab', [0, 5]],
    ]);
    expect(timeline[4]?.sites?.[load]).toHaveLength(1);
  });

  test(`${target.id} ignores ineffective stalls, empty tabs and unused limits`, async () => {
    const { timeline } = await play(target, [
      open,
      { action: 'pageIsBusy', args: [0, 700] },
      { action: 'pageIsBusy', args: [0, 60] },
      { action: 'killTab', args: [1, 0] },
      { action: 'storageIsFull', args: [5, 0] },
      save,
    ]);
    expect(timeline[2]?.sites?.['pageIsBusy']?.some(({ fired }) => fired)).toBe(
      false
    );
    expect(timeline[3]?.sites?.['killTab']?.some(({ fired }) => fired)).toBe(
      false
    );
    expect(timeline[4]?.sites?.['storageIsFull']).toEqual([]);
    expect(timeline[5]?.sites?.['storageIsFull']).toContainEqual({
      args: [5, 0],
      fired: true,
      placement: 'before',
    });
  });
}
