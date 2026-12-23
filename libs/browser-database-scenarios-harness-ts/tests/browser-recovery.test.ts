import { expect, test } from 'bun:test';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { replayScenario } from '@pkgs/deterministic-scenario-shared-ts/replay';
import { BROWSER_DATABASE_TARGETS } from '../src/targets';

test('settleBrowser waits for tabs to converge on a successor shared worker started after a busy worker timeout', async () => {
  const target = present(
    BROWSER_DATABASE_TARGETS.find(
      ({ id }) => id === 'browser-database/shared-worker'
    ),
    'browser-database/shared-worker'
  );
  const outcome = await replayScenario(
    target,
    {
      target: 'browser-database/shared-worker',
      fidelity: 'in-process',
      seed: 6,
      input: {
        announcesClosing: false,
        announcesFreezing: false,
        tabs: 2,
      },
      network: null,
      steps: [
        { action: 'elapse', args: [1335] },
        { action: 'pageIsBusy', args: [0, 700] },
        { action: 'save', args: [0, 0] },
        { action: 'freezeTab', args: [1, 0] },
        { action: 'sharedWorkerIsBusy', args: [0, 8701] },
      ],
      decisions: {
        schedule: { rest: 'first', picks: [] },
        network: { rest: 'reliable', picks: [] },
      },
    },
    null
  );
  expect(outcome.failure).toBeNull();
});
