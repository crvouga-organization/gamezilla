import { expect, test } from 'bun:test';
import { exploreFaults } from '@platform/deterministic-scenario-shared/fault-exploration';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import { exploratorySuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { HTTP_FAULTS } from '@platform/sync-engine-harness/catalog';
import { SYNC_TARGET } from '@platform/sync-engine-harness/system';

exploratorySuite([SYNC_TARGET], {
  seed: 'pull-request',
  batches: 12,
  scenariosPerBatch: 12,
  schedulesPerBase: 20,
});

test('a device learns about a silent server write after refresh service returns', async () => {
  const outcome = await replayScenario(
    SYNC_TARGET,
    {
      target: SYNC_TARGET.id,
      fidelity: 'in-process',
      seed: 2147483637,
      input: {
        atAppPace: false,
        bufferOutboundLive: false,
        clientCount: 2,
        liveResendOnReconnect: false,
        rowImageFanout: false,
      },
      steps: [
        {
          action: 'server',
          args: [
            {
              args: { body: '+', noteId: 'n0' },
              name: 'insertCatalogNoteSilent',
            },
          ],
        },
        { action: 'auth', args: ['c1', 'refreshUnavailable'] },
      ],
      network: null,
      decisions: {
        schedule: { rest: 'first', picks: [] },
        network: { rest: 'reliable', picks: [] },
      },
    },
    null
  );
  expect(outcome.failure).toBeNull();
  expect(outcome.commands.applied).toBe(2);
  expect(outcome.checks['sync.devices-recover-by-themselves']).toBeGreaterThan(
    0
  );
});

test('a saved note reaches every HTTP variant and each measured device boundary independently', async () => {
  const target = SYNC_TARGET;
  const base = await replayScenario(
    target,
    {
      target: target.id,
      fidelity: 'in-process',
      seed: 117,
      input: {
        clientCount: 2,
        atAppPace: false,
        bufferOutboundLive: false,
        liveResendOnReconnect: false,
        rowImageFanout: false,
      },
      network: null,
      decisions: null,
      steps: [
        { action: 'write', args: [{ by: 'c0', note: 1, refused: false }] },
        { action: 'elapse', args: [2500] },
      ],
    },
    null
  );
  expect(base.failure).toBeNull();
  const requests = base.timeline.flatMap(
    (entry) => entry.sites?.['armHttpFault']?.map((site) => site.args[1]) ?? []
  );
  for (const fault of HTTP_FAULTS) expect(requests).toContainEqual(fault);
  const faults = target.actions
    .filter(({ fault }) => fault !== null)
    .map(({ name }) => name)
    .sort();
  for (const entry of base.timeline)
    expect(Object.keys(entry.sites ?? {}).sort()).toEqual(faults);
  const opening = await replayScenario(
    target,
    {
      ...base.scenario,
      steps: [{ action: 'restart', args: ['c0'] }],
    },
    null
  );
  expect(opening.failure).toBeNull();
  for (const only of faults) {
    const sweep = await exploreFaults({
      target,
      base: only === 'failNextOpen' ? opening : base,
      only,
      maxReplays: 500,
      expired: () => false,
      limits: null,
    });
    expect(sweep.failures.map((o) => o.failure)).toEqual([]);
    expect(sweep.complete).toBe(true);
    expect(sweep.candidates).toBeGreaterThan(0);
    expect(sweep.fired).toBe(sweep.candidates);
  }
}, 120_000);

test('a second tab can open on the same database while refresh is unavailable', async () => {
  const target = SYNC_TARGET;
  const result = await replayScenario(
    target,
    {
      target: target.id,
      fidelity: 'in-process',
      seed: 24,
      input: {
        atAppPace: false,
        bufferOutboundLive: false,
        clientCount: 2,
        liveResendOnReconnect: false,
        rowImageFanout: false,
      },
      network: null,
      steps: [
        { action: 'auth', args: ['c1', 'refreshUnavailable'] },
        { action: 'addPeerEngine', args: ['c2', 'c1'] },
      ],
      decisions: {
        schedule: { rest: 'first', picks: [] },
        network: { rest: 'reliable', picks: [] },
      },
    },
    null
  );
  expect(result.failure).toBeNull();
  expect(result.commands.applied).toBe(2);
  expect(result.observed).toMatchObject({ devices: 3 });
  expect(result.checks['sync.devices-agree-after-recovery']).toBeGreaterThan(0);
});
