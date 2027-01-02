import { expect, test } from 'bun:test';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import { SYNC_TARGET, syncSetup } from '@platform/sync-engine-harness/system';

async function play(steps: ScenarioStep[]) {
  return replayScenario(
    SYNC_TARGET,
    {
      ...syncSetup(25),
      target: SYNC_TARGET.id,
      input: {
        atAppPace: false,
        clientCount: 1,
        liveResendOnReconnect: false,
        rowImageFanout: false,
      },
      decisions: {
        schedule: { rest: 'first', picks: [] },
        network: { rest: 'reliable', picks: [] },
      },
      steps,
    },
    null
  );
}

// regression: issue-4053 — repeated refusals while the sign-in is
// unavailable must not push the upload backoff past the 90s recovery
// window, so writes still send by themselves once the sign-in works.
test('a device recovers by itself after repeated auth refusals and restarts', async () => {
  const result = await play([
    { action: 'auth', args: ['c0', 'refreshUnavailable'] },
    { action: 'write', args: [{ by: 'c0', note: 0, refused: false }] },
    { action: 'background', args: ['c0'] },
    { action: 'write', args: [{ by: 'c0', note: 0, refused: false }] },
    { action: 'write', args: [{ by: 'c3', note: 0, refused: false }] },
    { action: 'foreground', args: ['c0'] },
    { action: 'serverRestart', args: [] },
    { action: 'serverRestart', args: [] },
    { action: 'write', args: [{ by: 'c0', note: 0, refused: false }] },
    { action: 'brokerRestart', args: [] },
    { action: 'restoreNetwork', args: [] },
    { action: 'brokerRestart', args: [] },
    { action: 'serverRestart', args: [] },
    { action: 'write', args: [{ by: 'c0', note: 0, refused: false }] },
    { action: 'serverRestart', args: [] },
    { action: 'write', args: [{ by: 'c2', note: 0, refused: false }] },
    { action: 'write', args: [{ by: 'c1', note: 0, refused: false }] },
    { action: 'write', args: [{ by: 'c1', note: 0, refused: false }] },
    { action: 'write', args: [{ by: 'c0', note: 0, refused: false }] },
    {
      action: 'domain',
      args: [
        { args: { spaceId: 's0' }, clientId: 'c0', mutation: 'joinSpace' },
      ],
    },
    { action: 'brokerRestart', args: [] },
  ]);
  expect(result.failure).toBeNull();
  expect(result.commands.skipped).toBe(0);
});

test('wakes during auth refusals do not leave a write past the recovery window', async () => {
  const steps: ScenarioStep[] = [
    { action: 'auth', args: ['c0', 'refreshUnavailable'] },
  ];
  for (let i = 0; i < 10; i += 1) {
    steps.push({ action: 'write', args: [{ by: 'c0', note: 0, refused: false }] });
    steps.push({ action: 'background', args: ['c0'] });
    steps.push({ action: 'foreground', args: ['c0'] });
  }
  const result = await play(steps);
  expect(result.failure).toBeNull();
});
