import { expect, test } from 'bun:test';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import { parseScenario } from '@platform/deterministic-scenario-shared/scenario';
import { SYNC_TARGET } from '@platform/sync-engine-harness/system';
import counterexample from './first-answer-after-save.scenario.json';

test('a first answer taken without a fence does not take back text the device showed and the server holds', async () => {
  const outcome = await replayScenario(
    SYNC_TARGET,
    parseScenario(counterexample),
    null
  );
  expect(outcome.failure).toBeNull();
});
