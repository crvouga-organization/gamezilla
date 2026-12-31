import { expect, test } from 'bun:test';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import {
  type KnownDefect,
  knownDefectSuite,
} from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { ARCADE_DEFECTS, MATCH_RECOVERY_DEFECTS } from './arcade-defects';
import {
  INPUT_QUEUE_DEFECTS,
  INPUT_QUEUE_RECOVERY_DEFECT,
} from './input-queue-defects';
import { LEFTOVER_DEFECT, LIFECYCLE_DEFECT } from './lifecycle-defects';

knownDefectSuite([
  ...ARCADE_DEFECTS,
  ...INPUT_QUEUE_DEFECTS,
  ...MATCH_RECOVERY_DEFECTS,
]);
knownDefectSuite([LEFTOVER_DEFECT, LIFECYCLE_DEFECT], {
  ...DEFECT_SEARCH,
  batches: 3,
  scenariosPerBatch: 5,
  minimizingReplays: 10,
});

function checkRecovery(
  { name, faulty, correct, breaks }: KnownDefect,
  steps: readonly ScenarioStep[],
  ...faults: string[]
): void {
  test(`recovery detects ${name} only at settlement`, async () => {
    const failed = await replayScenario(
      faulty,
      {
        target: faulty.id,
        fidelity: 'in-process',
        seed: 11,
        network: null,
        decisions: null,
        input: null,
        steps,
      },
      null
    );
    expect(failed.failure).toMatchObject({
      phase: 'settle',
      invariant: breaks,
    });
    const fixed = await replayScenario(
      correct,
      { ...failed.scenario, target: correct.id },
      null
    );
    expect(fixed.failure).toBeNull();
    for (const outcome of [failed, fixed]) {
      expect(outcome.checks[breaks]).toBe(1);
      for (const fault of faults)
        expect(
          outcome.timeline.some(({ sites }) =>
            sites?.[fault]?.some((site) => site.fired)
          )
        ).toBe(true);
    }
  });
}

for (const defect of MATCH_RECOVERY_DEFECTS)
  checkRecovery(
    defect,
    [
      { action: 'steer', args: [0, 0, 1, 13] },
      { action: 'run', args: [1] },
      { action: 'steer', args: [1, 1, 9, 13] },
      { action: 'duplicateInput', args: [0] },
      { action: 'resume', args: [] },
    ],
    'duplicateInput',
    'resume'
  );

checkRecovery(
  INPUT_QUEUE_RECOVERY_DEFECT,
  [
    { action: 'send', args: [0, 5, 1] },
    { action: 'run', args: [1] },
    { action: 'send', args: [1, 5, 4] },
    { action: 'send', args: [1, 5, 1] },
    { action: 'send', args: [2, 5, 4] },
    { action: 'duplicateInput', args: [1] },
    { action: 'startAgain', args: [] },
  ],
  'duplicateInput',
  'startAgain'
);

checkRecovery(
  LIFECYCLE_DEFECT,
  [
    { action: 'interruptScreens', args: [499] },
    { action: 'playRoomLifecycle', args: ['quad-shared', 2] },
  ],
  'interruptScreens'
);
