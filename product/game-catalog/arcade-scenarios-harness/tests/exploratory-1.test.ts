import { expect, test } from 'bun:test';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import { exploratorySuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { ONLINE_TARGETS } from '../src/targets';

exploratorySuite(
  ONLINE_TARGETS.filter((_, index) => index % 2 === 0),
  { seed: 'pull-request', batches: 10, scenariosPerBatch: 8 }
);

for (const target of ONLINE_TARGETS)
  test(
    target.id + ' confirms travel when a message changes arrival time',
    async () => {
      const wait = { action: 'wait', args: [250] };
      const args = [0, 6, 0];
      const travel = { action: 'travel', args };
      const returnTrip = { action: 'travel', args: [0, 0, 0] };
      const result = await replayScenario(
        target,
        {
          target: target.id,
          fidelity: 'in-process',
          seed: 11,
          input: null,
          network: null,
          decisions: null,
          steps: [wait, travel, wait, travel, wait, returnTrip, wait],
        },
        null
      );
      expect(result.failure).toBeNull();
      const sites = result.timeline.map((step) => step.sites?.['travel']);
      expect(sites[0]).toContainEqual({
        args,
        placement: 'before',
        fired: false,
      });
      expect(sites[1]).toEqual([]);
      expect(sites[2]?.filter((site) => site.fired)).toEqual([
        { args, placement: 'before', fired: true },
      ]);
      expect(sites[3]).toEqual([]);
      expect(sites[4]?.filter((site) => site.fired)).toEqual([]);
      expect(sites[6]?.filter((site) => site.fired)).toEqual([
        { args: returnTrip.args, placement: 'before', fired: true },
      ]);
      expect(sites[6]).not.toContainEqual({
        args,
        placement: 'before',
        fired: false,
      });
    }
  );
