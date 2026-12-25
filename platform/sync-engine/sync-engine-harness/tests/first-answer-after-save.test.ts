import { expect, test } from 'bun:test';
import { replayScenario } from '@pkgs/deterministic-scenario-shared-ts/replay';
import { parseScenario } from '@pkgs/deterministic-scenario-shared-ts/scenario';
import { SYNC_TARGET } from '@pkgs/sync-engine-harness-ts/system';
import counterexample from './first-answer-after-save.scenario.json';

test('a first answer taken without a fence does not take back text the device showed and the server holds', async () => {
  const outcome = await replayScenario(
    SYNC_TARGET,
    parseScenario(counterexample),
    null
  );
  expect(outcome.failure).toBeNull();
});
