import { expect, test } from 'bun:test';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import { exampleSetup } from '@platform/deterministic-scenario-shared/script-lifecycle';
import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { ATTEMPT_DEFECTS } from './attempt-defects';
import { WORKSPACE_DEFECTS } from './workspace-defects';

knownDefectSuite(ATTEMPT_DEFECTS);
knownDefectSuite(WORKSPACE_DEFECTS, {
  ...DEFECT_SEARCH,
  scenariosPerBatch: 4,
  minimizingReplays: 20,
});

for (const { faulty, correct, breaks } of ATTEMPT_DEFECTS) {
  if (breaks !== 'puzzle.complete-history-recovers-after-partial-read')
    continue;
  test(`${correct.id} checks earlier interrupted attempts even after starting again`, async () => {
    const result = await replayScenario(
      faulty,
      {
        ...exampleSetup('two interrupted attempts'),
        target: faulty.id,
        steps: [
          { action: 'followSolution', args: [4] },
          { action: 'openIncompleteSave', args: [0] },
          { action: 'startAgain', args: [] },
          { action: 'openIncompleteSave', args: [3] },
        ],
      },
      null
    );
    expect(result.commands.applied).toBe(4);
    expect(result.failure).toMatchObject({
      phase: 'settle',
      invariant: breaks,
    });
    const fixed = await replayScenario(
      correct,
      { ...result.scenario, target: correct.id },
      null
    );
    expect(fixed.failure).toBeNull();
    expect(fixed.features).toContain('fired:openIncompleteSave@recovery');
    expect(fixed.timeline[0]?.sites?.['openIncompleteSave']).toContainEqual({
      args: [],
      placement: 'after',
      phase: 'recovery',
      picks: 4,
    });
    expect(fixed.checks[breaks]).toBe(1);
  });
}
