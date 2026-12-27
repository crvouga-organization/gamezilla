import { expect, test } from 'bun:test';
import { exploreFaults } from '@platform/deterministic-scenario-shared/fault-exploration';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import { SQL_CLIENT_WEB_TARGET as target } from '../src/system';

async function play(
  steps: readonly ScenarioStep[],
  backend = 'web-harness-opfs'
) {
  const outcome = await replayScenario(
    target,
    {
      target: target.id,
      seed: 9,
      fidelity: 'in-process',
      decisions: null,
      network: null,
      input: { backend, tabCount: 2, poolCapacity: 2, schemaEpoch: 1 },
      steps,
    },
    null
  );
  expect(outcome.failure).toBeNull();
  for (const { sites } of outcome.timeline)
    expect(Object.keys(sites ?? {}).sort()).toEqual([
      'corruptStore',
      'fillPool',
      'killTab',
    ]);
  return outcome;
}

const connect = { action: 'connect', args: ['t1'] };
const fill = { action: 'fillPool', args: [] };
const corrupt = { action: 'corruptStore', args: [] };

test('a fault sweep reaches the selected port and each OPFS failure at open', async () => {
  const base = await play([connect]);
  expect(base.timeline[0]?.sites?.['killTab']).toEqual([
    { placement: 'after', args: ['t1'] },
  ]);
  const report = await exploreFaults({
    target,
    base,
    maxReplays: 10,
    limits: null,
    expired: () => false,
  });
  expect(report.complete).toBe(true);
  expect(report.byFault['killTab']?.fired).toBe(1);
  expect(report.byFault['corruptStore']?.fired).toBe(1);
  expect(report.byFault['fillPool']?.fired).toBe(1);
  expect(report.unconfirmed).toBe(0);
  expect(report.failures).toEqual([]);
});

test('a sweep injects both OPFS faults when a survivor reopens saved work', async () => {
  const base = await play([
    { action: 'put', args: [{ tabId: 't0', key: 'a', value: '1' }] },
    connect,
    { action: 'killTab', args: ['t0'] },
  ]);
  const report = await exploreFaults({
    target,
    base,
    phase: 'recovery',
    maxReplays: 2,
    limits: null,
    expired: () => false,
    observe: ({ checks }) => {
      expect(checks['sql-client.owner-recovers']).toBe(1);
      expect(checks['sql-client.writes-survive-failover']).toBe(1);
    },
  });
  expect(report.complete).toBe(true);
  expect(report.byFault['fillPool']?.fired).toBe(1);
  expect(report.byFault['corruptStore']?.fired).toBe(1);
  expect(report.failures).toEqual([]);
});

test('the owner must encounter the failure and the killed tab must have been connected', async () => {
  const { timeline } = await play([
    fill,
    { action: 'freePool', args: [] },
    connect,
    { action: 'killTab', args: ['t0'] },
    fill,
    corrupt,
    { action: 'disconnect', args: ['t1'] },
    connect,
  ]);
  const fired = [];
  for (const { step, sites } of timeline)
    for (const [name, entries] of Object.entries(sites ?? {}))
      for (const site of entries.filter((entry) => entry.fired))
        fired.push([step, name, site.args]);
  expect(fired).toEqual([[7, 'corruptStore', []]]);
  expect(timeline[7]?.sites?.['fillPool']).toEqual([]);
});

test('a memory-backed owner has no OPFS sites', async () => {
  const { timeline } = await play([fill, corrupt, connect], 'emulates-sqlite');
  for (const { sites } of timeline) {
    expect(sites?.['fillPool']).toEqual([]);
    expect(sites?.['corruptStore']).toEqual([]);
  }
});
