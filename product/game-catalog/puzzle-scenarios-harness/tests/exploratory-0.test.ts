import { expect, test } from 'bun:test';
import { executionDigest } from '@platform/deterministic-scenario-shared/outcome';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import { exampleSetup } from '@platform/deterministic-scenario-shared/script-lifecycle';
import { CONTENT_TARGET } from '@product/game-puzzle-harness/content-system';
import { WORKSPACE_TARGETS } from '../src/targets';
import { explorePuzzles } from './explore-puzzles';

explorePuzzles(0);

test('a fixture needing publication waits until the author is back online', async () => {
  const setup = {
    action: 'arrangePersonalAttempt',
    args: [{ fresh: false, title: 'River' }],
  };
  const redo = {
    action: 'changeContentAttempt',
    args: ['bob:phone', { kind: 'redo' }],
  };
  const outcome = await replayScenario(
    CONTENT_TARGET,
    {
      target: CONTENT_TARGET.id,
      fidelity: 'in-process',
      seed: 1049102850,
      input: null,
      network: null,
      decisions: null,
      steps: [
        { action: 'contentDeviceOffline', args: ['alice:phone'] },
        setup,
        redo,
        { action: 'contentDeviceOnline', args: ['alice:phone'] },
        setup,
        redo,
      ],
    },
    null
  );
  expect(outcome.failure).toBeNull();
  expect(outcome.commands).toMatchObject({ skipped: 2, applied: 4 });
  expect(outcome.scenario.steps.at(-1)).toEqual(redo);
});

for (const target of WORKSPACE_TARGETS)
  test(
    target.id +
      ' records device disconnection once and verifies offline restart',
    async () => {
      const args = ['bob:tablet'];
      const offline = { action: 'contentDeviceOffline', args };
      const result = await replayScenario(
        target,
        {
          target: target.id,
          fidelity: 'in-process',
          seed: 11,
          input: null,
          network: null,
          decisions: null,
          steps: [
            offline,
            offline,
            { action: 'reopenContentDevice', args },
            { action: 'contentDeviceOnline', args },
          ],
        },
        null
      );
      expect(result.failure).toBeNull();
      const [first, repeated, restart, online] = result.timeline.map(
        (step) => step.sites
      );
      const offered = first?.['contentDeviceOffline']?.filter(
        (site) => site.placement === 'initial'
      );
      expect(offered?.map((site) => site.args)).toEqual([
        ['alice:phone'],
        ['alice:tablet'],
        ['bob:phone'],
        ['bob:tablet'],
      ]);
      expect(first?.['contentDeviceOffline']).toContainEqual({
        args,
        fired: true,
      });
      expect(repeated?.['contentDeviceOffline']).toHaveLength(3);
      expect(
        repeated?.['contentDeviceOffline']?.some(
          (site) => site.args[0] === args[0]
        )
      ).toBe(false);
      expect(repeated?.['reopenContentDevice']).toContainEqual({
        args,
        placement: 'after',
      });
      expect(restart?.['reopenContentDevice']).toContainEqual({
        args,
        fired: true,
      });
      expect(online?.['contentDeviceOffline']).toContainEqual({
        args,
        placement: 'after',
      });
    }
  );

for (const target of WORKSPACE_TARGETS)
  test(`${target.id} recovers a failed save retried offline before restarting`, async () => {
    const result = await replayScenario(
      target,
      {
        ...exampleSetup('retry while disconnected'),
        target: target.id,
        steps: [
          { action: 'retryFailedPositionOffline', args: [] },
          { action: 'reopenContentDevice', args: ['bob:tablet'] },
        ],
      },
      null
    );
    expect(result.failure).toBeNull();
    expect(result.features).toContain('fired:retryFailedPositionOffline');
    expect(result.features).toContain(
      'fired:retryFailedPositionOffline@before-commit'
    );
    expect(
      result.timeline[0]?.sites?.['retryFailedPositionOffline']
    ).toContainEqual({
      args: [],
      placement: 'initial',
      phase: 'before-commit',
    });
    expect(result.features).toContain('fired:reopenContentDevice');
    expect(result.checks['puzzle.retried-position-survives-recovery']).toBe(1);
    const replay = await replayScenario(target, result.scenario, null);
    expect(replay.failure).toBeNull();
    expect(replay.timeline).toEqual(result.timeline);
    expect(executionDigest(replay)).toBe(executionDigest(result));
  });
