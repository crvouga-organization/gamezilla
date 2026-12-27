import { expect, test } from 'bun:test';
import { exploreFaults } from '@platform/deterministic-scenario-shared/fault-exploration';
import type { ScenarioOutcome } from '@platform/deterministic-scenario-shared/outcome';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import { exampleSetup } from '@platform/deterministic-scenario-shared/script-lifecycle';
import { exploratorySuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { LIVE_DELIVERY_TARGET } from '@product/game-session-harness/live-network-system';
import { LIVE_GAMES_TARGET } from '../src/race-target';
import { LIVE_GAME_TARGETS } from '../src/targets';

exploratorySuite(LIVE_GAME_TARGETS, {
  seed: 'pull-request',
  batches: 12,
  scenariosPerBatch: 10,
  schedulesPerBase: 20,
});

test('a running race exposes every live game fault to a sweep', async () => {
  const target = LIVE_GAMES_TARGET;
  const base = await replayScenario(
    target,
    {
      ...exampleSetup('live fault sweep'),
      target: target.id,
      steps: [{ action: 'elapse', args: [100] }],
    },
    null
  );
  expect(base.failure).toBeNull();
  const faults = target.actions.filter(({ fault }) => fault);
  const report = await exploreFaults({
    target,
    base,
    maxReplays: 256,
    limits: null,
    expired: () => false,
  });
  expect(report.complete).toBe(true);
  expect(report.failures).toEqual([]);
  expect(report.fired).toBe(report.candidates);
  for (const { name } of faults)
    expect(report.byFault[name]?.fired).toBeGreaterThan(0);
}, 120_000);

test('an unusable forgery or a disconnected sender never confirms an input', async () => {
  const target = LIVE_GAMES_TARGET;
  const frame = { by: 'alice', side: 'black', kind: 'another side', value: 99 };
  const result = await replayScenario(
    target,
    {
      ...exampleSetup('invalid forgeries'),
      target: target.id,
      steps: [
        { action: 'forgeInput', args: [{ ...frame, side: 'white' }] },
        { action: 'disconnect', args: [frame.by] },
        { action: 'forgeInput', args: [frame] },
        { action: 'serverKill', args: [] },
      ],
    },
    null
  );
  expect(result.failure).toBeNull();
  expect(result.commands.skipped).toBe(0);
  expect(result.features).not.toContain('fired:forgeInput');
  expect(result.timeline.at(-1)?.sites?.['reloadDevice']).toEqual([]);
});

test('datagram faults change delivery and replay exactly while a clear window stays unconfirmed', async () => {
  const target = LIVE_DELIVERY_TARGET;
  const clear = {
    hold: false,
    faults: { latencyMeanMs: 0, latencyJitterMs: 0, dropProbability: 0 },
  };
  const base = await replayScenario(
    target,
    {
      ...exampleSetup('datagram windows'),
      target: target.id,
      steps: [{ action: 'impairNetwork', args: [clear] }],
    },
    null
  );
  expect(base.failure).toBeNull();
  expect(base.features).not.toContain('fired:impairNetwork');
  const windows: ScenarioOutcome[] = [];
  const report = await exploreFaults({
    target,
    base,
    maxReplays: 20,
    limits: null,
    expired: () => false,
    observe: (outcome) => windows.push(outcome),
  });
  expect(report.complete).toBe(true);
  expect(report.fired).toBe(report.candidates);
  expect(report.failures).toEqual([]);
  for (const { scenario, timeline, decisions } of windows) {
    const replay = await replayScenario(target, scenario, null);
    expect(replay.failure).toBeNull();
    expect(replay.timeline).toEqual(timeline);
    expect(replay.decisions).toEqual(decisions);
  }
}, 120_000);
