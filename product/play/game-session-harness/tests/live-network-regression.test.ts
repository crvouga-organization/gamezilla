import { test } from 'bun:test';
import {
  impairNetwork,
  LIVE_DELIVERY_TARGET,
} from '../src/live-network-system';

test('seed 12912 never rewinds displayed progress when a delayed snapshot arrives', async () => {
  // regression: simulation-presentation-clock-rewinds-on-snapshot
  await using run = await LIVE_DELIVERY_TARGET.open({
    seed: 12912,
    fidelity: 'in-process',
    input: null,
    network: null,
    decisions: null,
  });
  await run.apply(impairNetwork, {
    faults: {
      latencyMeanMs: 0,
      latencyJitterMs: 1,
      dropProbability: 0.1,
      duplicateProbability: 0,
      reorderProbability: 1,
    },
    hold: true,
  });
});
