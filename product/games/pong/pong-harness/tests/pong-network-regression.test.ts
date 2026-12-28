import { expect, test } from 'bun:test';
import { exploreFaults } from '@platform/deterministic-scenario-shared/fault-exploration';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import { IMPAIRMENTS } from '@product/game-session-harness/delivery-window';
import { PONG_NETWORK_TARGET } from '@product/pong-harness/pong-network-system';
import { verifyRecovery } from './pong-network-checks';

test('seed 1 retains the recovered court when Bob returns', async () => {
  // regression: pong-recovered-court-pause-not-observed
  await verifyRecovery(
    1,
    {
      faults: {
        latencyMeanMs: 0,
        latencyJitterMs: 0,
        dropProbability: 0,
        duplicateProbability: 0,
        reorderProbability: 0,
      },
      hold: false,
    },
    'bob'
  );
});

test('Pong confirms a network change only when delivery or a connection changed', async () => {
  const target = PONG_NETWORK_TARGET;
  const clear = { latencyMeanMs: 0, latencyJitterMs: 0, dropProbability: 0 };
  const window = (faults: typeof clear, hold = false) => ({
    action: 'impairPongDelivery',
    args: [{ faults, hold }],
  });
  const duplicate = { ...clear, duplicateProbability: 1 };
  const steps = [
    window(clear),
    window(duplicate),
    window(clear, true),
    { action: 'interruptPongConnection', args: ['carol'] },
  ];
  const result = await replayScenario(
    target,
    {
      target: target.id,
      fidelity: 'in-process',
      seed: 11,
      input: null,
      network: null,
      decisions: { network: { rest: 'reliable', picks: [] } },
      steps,
    },
    null
  );
  expect(result.failure).toBeNull();
  expect(
    result.timeline.map((step) =>
      step.sites?.['impairPongDelivery']
        ?.filter((site) => site.fired)
        .map((site) => site.args)
    )
  ).toEqual([[], [], [[{ faults: clear, hold: true }]], []]);
  expect(
    result.timeline
      .at(-1)
      ?.sites?.['interruptPongConnection']?.filter((site) => site.fired)
      .map((site) => site.args)
  ).toEqual([['carol']]);
});

test('Pong can inject each delivery profile into a reliable recording', async () => {
  const target = PONG_NETWORK_TARGET;
  const base = await replayScenario(
    target,
    {
      target: target.id,
      fidelity: 'in-process',
      seed: 11,
      input: null,
      network: null,
      decisions: { network: { rest: 'reliable', picks: [] } },
      steps: [{ action: 'challengePongInput', args: [] }],
    },
    null
  );
  expect(base.failure).toBeNull();
  const report = await exploreFaults({
    target,
    base,
    expired: () => false,
    maxReplays: 20,
    limits: null,
  });
  expect(report.failures.map((result) => result.failure)).toEqual([]);
  expect(report.byFault['impairPongDelivery']).toMatchObject({
    candidates: IMPAIRMENTS.length * 2,
    fired: IMPAIRMENTS.length * 2,
  });
  expect(report.byFault['interruptPongConnection']).toMatchObject({
    candidates: 6,
    fired: 6,
  });
});

test.each([40, 65, 140])(
  'a rally that never has an empty network still finishes when every message takes %d ms',
  async (ms) => {
    const links = ['alice', 'bob', 'carol'].flatMap((id) => [
      `room:client:${id}>room:server`,
      `room:server>room:client:${id}`,
    ]);
    const clear = { latencyMeanMs: 0, latencyJitterMs: 0, dropProbability: 0 };
    const result = await replayScenario(
      PONG_NETWORK_TARGET,
      {
        target: PONG_NETWORK_TARGET.id,
        fidelity: 'in-process',
        seed: 11,
        input: null,
        network: null,
        decisions: {
          network: {
            rest: 'reliable',
            picks: links.flatMap((link) =>
              Array.from({ length: 1_000 }, (_, nth) => ({
                link,
                nth,
                deliveries: [ms],
              }))
            ),
          },
        },
        steps: [
          {
            action: 'impairPongDelivery',
            args: [{ faults: clear, hold: false }],
          },
        ],
      },
      null
    );
    expect(result.failure).toBeNull();
    expect(result.commands.applied).toBe(1);
  }
);
