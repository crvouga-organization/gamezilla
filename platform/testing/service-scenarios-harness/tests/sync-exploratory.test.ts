import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { exploreFaults } from '@platform/deterministic-scenario-shared/fault-exploration';
import type { ScenarioOutcome } from '@platform/deterministic-scenario-shared/outcome';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import { exploratorySuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { HTTP_FAULTS } from '@platform/sync-engine-harness/catalog';
import { liveNote } from '@platform/sync-engine-harness/reads';
import {
  SYNC,
  SYNC_TARGET,
  syncSetup,
} from '@platform/sync-engine-harness/system';

exploratorySuite([SYNC_TARGET], {
  seed: 'pull-request',
  batches: 12,
  scenariosPerBatch: 12,
  schedulesPerBase: 20,
});

test.each([
  ['before-commit', '<c0#1>'],
  ['after-commit', '<c0#1><c0#2>'],
] as const)(
  'an offline write survives a crash %s of the next write',
  async (phase, expected) => {
    const write = {
      action: 'write',
      args: [{ by: 'c0', note: 1, refused: false }],
    };
    const base = await replayScenario(
      SYNC_TARGET,
      {
        ...syncSetup(117),
        target: SYNC_TARGET.id,
        input: { clientCount: 2, atAppPace: false },
        steps: [{ action: 'offline', args: ['c0'] }, write, write],
      },
      null
    );
    expect(base.failure).toBeNull();
    const runs: ScenarioOutcome[] = [];
    const sweep = await exploreFaults({
      target: SYNC_TARGET,
      base,
      only: 'armCrashAt',
      phase,
      maxReplays: 2,
      expired: () => false,
      limits: null,
      observe: (outcome) => runs.push(outcome),
    });
    expect(sweep.failures.map((outcome) => outcome.failure)).toEqual([]);
    expect(sweep.complete).toBe(true);
    expect(sweep.byPhase).toMatchObject([
      { action: 'armCrashAt', phase, candidates: 2, fired: 2, recovered: 2 },
    ]);
    const second = present(
      runs.find((run) => run.timeline[2]?.action === 'armCrashAt'),
      'a crash during the second save'
    );
    expect(second.observed).toMatchObject({ devices: 1, restartsOwed: 1 });
    const inspecting = systemTarget({
      ...SYNC,
      settle: async (probe) => {
        expect(probe.surface.clients.has('c0')).toBe(false);
        expect(
          probe.surface.record.writes.map(({ piece }) => piece).join('')
        ).toBe(expected);
        await SYNC.settle?.(probe);
        for (const id of ['server', 'c0', 'c1']) {
          const note = await probe.run.read(liveNote, id, 'shared-1');
          expect(note?.body).toBe(expected);
        }
      },
    });
    const replay = await replayScenario(inspecting, second.scenario, null);
    expect(replay.failure).toBeNull();
    expect(replay.features).toContain(`fired:armCrashAt@${phase}`);
    expect(replay.checks['sync.saved-writes-get-one-verdict']).toBe(1);
  }
);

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

function expectLostAnswers(base: ScenarioOutcome): void {
  const lostAnswers = base.timeline.flatMap(
    (entry) =>
      entry.sites?.['armHttpFault']?.flatMap(({ phase, args }) =>
        phase === 'before-ack' && args[0] === 'c0' ? [args[1]] : []
      ) ?? []
  );
  for (const fault of [
    { kind: 'dropMutationsResponse' },
    { kind: 'failMutationsAfterCommit' },
    { kind: 'abortResponseBody', route: 'mutations' },
  ])
    expect(lostAnswers).toContainEqual(fault);
  expect(lostAnswers).not.toContainEqual({
    kind: 'abortResponseBody',
    route: 'query',
  });
}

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
  expectLostAnswers(base);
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
