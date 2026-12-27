import { expect } from 'bun:test';
import { exploreFaults } from '@platform/deterministic-scenario-shared/fault-exploration';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import type { JsonValue } from '@platform/test-runtime-shared/json';
import type { Engine } from '../src/server-store';

type StoreSetup = Engine | Readonly<Record<string, JsonValue>>;

export async function trace(
  target: ScenarioTarget,
  setup: StoreSetup,
  ...steps: ScenarioStep[]
) {
  const outcome = await replayScenario(
    target,
    {
      target: target.id,
      fidelity: 'in-process',
      input: typeof setup === 'string' ? { engine: setup, callers: 2 } : setup,
      seed: 38,
      decisions: null,
      network: null,
      steps,
    },
    null
  );
  expect(outcome.failure).toBeNull();
  const names = target.actions
    .filter(({ fault }) => fault !== null)
    .map(({ name }) => name)
    .sort();
  for (const { sites } of outcome.timeline)
    expect(Object.keys(sites ?? {}).sort()).toEqual(names);
  return outcome;
}

export async function sweep(
  target: ScenarioTarget,
  setup: StoreSetup,
  ...steps: ScenarioStep[]
) {
  const base = await trace(target, setup, ...steps);
  const report = await exploreFaults({
    target,
    base,
    maxReplays: 200,
    expired: () => false,
    limits: null,
  });
  expect(report.failures.map((o) => o.failure)).toEqual([]);
  expect(report.complete).toBe(true);
  expect(report.fired).toBe(report.candidates);
  return Object.keys(report.byFault).sort();
}
