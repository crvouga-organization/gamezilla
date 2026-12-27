import { expect, test } from 'bun:test';
import { exploreFaults } from '@platform/deterministic-scenario-shared/fault-exploration';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import { exploratorySuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { SPACE_FAULTS } from '../src/space-faults';
import { SPACE_MEMBERSHIP_TARGET } from '../src/space-membership-target';
import { SPACE_TARGETS } from '../src/targets';

exploratorySuite(SPACE_TARGETS, {
  seed: 'pull-request',
  batches: 20,
  scenariosPerBatch: 12,
});

test('a membership change reaches every call, admission, restart and delivery fault', async () => {
  const target = SPACE_MEMBERSHIP_TARGET;
  const scenario = {
    target: target.id,
    fidelity: 'in-process',
    seed: 984,
    input: null,
    decisions: null,
    network: null,
    steps: [
      { action: 'joinSpace', args: ['bob'] },
      { action: 'leaveSpace', args: ['bob'] },
    ],
  } as const;
  const base = await replayScenario(target, scenario, null);
  expect(base.failure).toBeNull();
  const report = await exploreFaults({
    target,
    base,
    limits: null,
    maxReplays: 200,
    expired: () => false,
  });
  expect(report.failures.map((o) => o.failure)).toEqual([]);
  expect(Object.keys(report.byFault).sort()).toEqual(
    Object.keys(SPACE_FAULTS).sort()
  );
  expect(report.complete).toBe(true);
  expect(report.fired).toBe(report.candidates);
  expect(
    Object.fromEntries(
      report.byPhase.map(({ action, phase }) => [action, phase])
    )
  ).toEqual({
    workerStopsAfterSaving: 'after-commit',
    nextAnswerIsLost: 'before-ack',
  });
  const armed = await replayScenario(
    target,
    { ...scenario, steps: [{ action: 'nextCallFails', args: [] }] },
    null
  );
  expect(armed.features).toContain('watch:nextCallFails');
  expect(armed.features).not.toContain('fired:nextCallFails');
}, 60000);
