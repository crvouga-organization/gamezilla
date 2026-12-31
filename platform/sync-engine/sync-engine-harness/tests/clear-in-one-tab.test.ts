import { expect, test } from 'bun:test';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import { SYNC_TARGET, syncSetup } from '@platform/sync-engine-harness/system';

async function play(steps: ScenarioStep[]) {
  return replayScenario(
    SYNC_TARGET,
    {
      ...syncSetup(1541198636),
      target: SYNC_TARGET.id,
      input: {
        atAppPace: true,
        clientCount: 2,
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

const OUTDATED_TAB_CLEARS = [
  { action: 'write', args: [{ by: 'c0', note: 0, refused: false }] },
  { action: 'addPeerEngine', args: ['c3', 'c1'] },
  { action: 'protocolCut', args: ['c1'] },
  { action: 'clearLocalData', args: ['c1'] },
];

test('the other tabs of a database reload when one tab clears it, as the wipe channel makes them', async () => {
  const result = await play(OUTDATED_TAB_CLEARS);
  expect(result.failure).toBeNull();
  expect(result.commands.skipped).toBe(0);
  expect(result.timeline.at(-1)?.changed).toContain('restartsOwed');
});

test('clearing a tab without others owes no restart', async () => {
  const result = await play([
    { action: 'write', args: [{ by: 'c0', note: 0, refused: false }] },
    { action: 'clearLocalData', args: ['c1'] },
  ]);
  expect(result.failure).toBeNull();
  expect(result.timeline.at(-1)?.changed ?? []).not.toContain('restartsOwed');
});
