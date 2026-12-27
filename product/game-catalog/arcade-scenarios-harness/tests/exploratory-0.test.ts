import { expect, test } from 'bun:test';
import { exploreFaults } from '@platform/deterministic-scenario-shared/fault-exploration';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import { exploratorySuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import {
  INPUT_QUEUE_TARGET,
  MATCH_TARGETS,
  ROOM_TARGETS,
} from '../src/targets';

exploratorySuite([...MATCH_TARGETS, INPUT_QUEUE_TARGET], {
  seed: 'pull-request',
  batches: 10,
  scenariosPerBatch: 8,
});

exploratorySuite(ROOM_TARGETS, {
  seed: 'pull-request',
  strategies: ['rare', 'faults'],
  batches: 2,
  scenariosPerBatch: 8,
});

test('all accepted inputs can be repeated before and after they count', async () => {
  const target = INPUT_QUEUE_TARGET;
  const base = await replayScenario(
    target,
    {
      target: target.id,
      fidelity: 'in-process',
      seed: 5,
      network: null,
      decisions: null,
      input: null,
      steps: [
        { action: 'send', args: [0, 5, 1] },
        { action: 'send', args: [1, 5, 1] },
        { action: 'run', args: [1] },
      ],
    },
    null
  );
  expect(base.failure).toBeNull();
  const report = await exploreFaults({
    target,
    base,
    maxReplays: 10,
    limits: null,
    expired: () => false,
  });
  expect(report.failures.map((o) => o.failure)).toEqual([]);
  expect(report.byFault['duplicateInput']).toMatchObject({
    candidates: 5,
    fired: 5,
  });
  expect(report.byFault['startAgain']).toMatchObject({
    candidates: 4,
    fired: 4,
  });
});
