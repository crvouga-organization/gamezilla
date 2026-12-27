import { expect, test } from 'bun:test';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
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
