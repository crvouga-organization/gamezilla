import { expect, test } from 'bun:test';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import type { NetworkPick } from '@platform/test-runtime-shared/decisions';
import { LIVE_DELIVERY_TARGET, RACE_VIEWERS } from '../src/live-network-system';

const SETUP = {
  target: LIVE_DELIVERY_TARGET.id,
  fidelity: 'in-process',
  seed: 4056,
  input: null,
  network: null,
} as const;

const EVERY_MESSAGE = 1_000;

function lateBy(ms: number): readonly NetworkPick[] {
  const links = RACE_VIEWERS.flatMap((id) => [
    `room:client:${id}>room:server`,
    `room:server>room:client:${id}`,
  ]);
  return links.flatMap((link) =>
    Array.from({ length: EVERY_MESSAGE }, (_, nth) => ({
      link,
      nth,
      deliveries: [ms],
    }))
  );
}

test.each([40, 65, 140])(
  'a race that never has an empty network still finishes when every message takes %d ms',
  async (ms) => {
    const { failure, commands, observed } = await replayScenario(
      LIVE_DELIVERY_TARGET,
      {
        ...SETUP,
        steps: [
          { action: 'raceTogether', args: [] },
          { action: 'raceTogether', args: [] },
        ],
        decisions: { network: { rest: 'reliable', picks: lateBy(ms) } },
      },
      null
    );
    expect(failure).toBeNull();
    expect(commands.applied).toBe(2);
    expect(observed?.['errors']).toBe(0);
  }
);

test('traffic that outlives a paused race is reported', async () => {
  const run = await LIVE_DELIVERY_TARGET.open({
    seed: SETUP.seed,
    fidelity: SETUP.fidelity,
    input: null,
    network: null,
    decisions: null,
  });
  await run.read(({ session: { network } }) => {
    const link = { key: 'bounce' };
    network.setFaults({ latencyMeanMs: 30 }, link.key);
    network.register('here', () => network.send('here', 'there', null, link));
    network.register('there', () => network.send('there', 'here', null, link));
    network.send('here', 'there', null, link);
  });
  await expect(run[Symbol.asyncDispose]()).rejects.toThrow(
    'waitUntil timed out'
  );
});
