import { expect, test } from 'bun:test';
import { exploreFaults } from '@platform/deterministic-scenario-shared/fault-exploration';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import { exampleSetup } from '@platform/deterministic-scenario-shared/script-lifecycle';
import { exploratorySuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { SPACE_ROOMS_TARGET } from '../src/space-target';
import { REALTIME_TARGETS } from '../src/targets';

exploratorySuite(REALTIME_TARGETS, {
  seed: 'pull-request',
  batches: 20,
  scenariosPerBatch: 12,
});

const target = SPACE_ROOMS_TARGET;
const tap = {
  action: 'tapCounter',
  args: [{ device: 'alice-phone', details: null }],
};

test('a counter tap exposes every space fault to a sweep', async () => {
  const base = await replayScenario(
    target,
    {
      ...exampleSetup('space fault sweep'),
      target: target.id,
      steps: [tap],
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

test('only delivered membership changes and sent forgeries count, including overlapping sends', async () => {
  const frame = { device: 'bob-phone', forgery: 'bare-command' };
  const forge = { action: 'forgeCommand', args: [frame] };
  const result = await replayScenario(
    target,
    {
      ...exampleSetup('overlapping space forgery'),
      target: target.id,
      steps: [
        { action: 'redeliverMembership', args: ['unknown'] },
        { action: 'together', args: [[tap, forge]] },
        { action: 'disconnect', args: [frame.device] },
        forge,
        { action: 'serverKill', args: [] },
      ],
    },
    null
  );
  expect(result.failure).toBeNull();
  expect(result.commands.skipped).toBe(0);
  const [unknown, overlap, closed, retry, stopped] = result.timeline;
  expect(
    unknown?.sites?.['redeliverMembership']?.some((site) => site.fired)
  ).toBe(false);
  expect(
    overlap?.sites?.['forgeCommand']
      ?.filter((site) => site.fired)
      .map((site) => site.args)
  ).toEqual([[frame]]);
  expect(
    closed?.sites?.['forgeCommand']?.map((site) => site.args)
  ).not.toContainEqual([frame]);
  expect(retry?.sites?.['forgeCommand']?.some((site) => site.fired)).toBe(
    false
  );
  expect(stopped?.sites?.['redeliverMembership']).toEqual([]);
});
