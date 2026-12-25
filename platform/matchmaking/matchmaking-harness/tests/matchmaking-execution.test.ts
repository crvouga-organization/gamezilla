import { expect, test } from 'bun:test';
import { executionDigest } from '@pkgs/deterministic-scenario-shared-ts/outcome';
import {
  readReplay,
  replayScenario,
} from '@pkgs/deterministic-scenario-shared-ts/replay';
import { deviceRange } from '@pkgs/matchmaking-root-harness-ts/devices';
import {
  answerIsLost,
  changeRange,
  requestArrivesAgain,
  statementFails,
  wait,
} from '@pkgs/matchmaking-root-harness-ts/matchmaking-actions';
import {
  MATCHMAKING_TARGET,
  matchmakingSetup,
} from '@pkgs/matchmaking-root-harness-ts/system';

test('a lost commit reply, a failed statement and a delayed retry survive JSON replay', async () => {
  await using script = await MATCHMAKING_TARGET.open(
    matchmakingSetup('delayed retry')
  );
  await script.apply(answerIsLost);
  await script.apply(wait, { person: 'alice', rating: 1500, range: 5 });
  await script.apply(statementFails, 1);
  await script.apply(changeRange, { person: 'alice', range: 200 });
  await script.apply(changeRange, { person: 'alice', range: 5 });
  await script.apply(requestArrivesAgain, 1, 2);
  expect(await script.read(deviceRange, { person: 'alice' })).toBe(5);
  const first = await script.finish();
  expect(first.failure).toBeNull();
  const { scenario } = readReplay(JSON.parse(JSON.stringify(first.scenario)));
  const replay = await replayScenario(MATCHMAKING_TARGET, scenario, null);
  expect(executionDigest(replay)).toBe(executionDigest(first));
  expect(replay.commands.skipped).toBe(0);
});
