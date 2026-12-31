import {
  executionDigest,
  firstDivergence,
} from '@platform/deterministic-scenario-shared/outcome';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import { SYNC_TARGET, syncSetup } from '@platform/sync-engine-harness/system';

const scenario = {
  ...syncSetup(),
  target: SYNC_TARGET.id,
  input: { clientCount: 2, atAppPace: false },
  steps: [{ action: 'elapse', args: [10] }],
};
const first = await replayScenario(SYNC_TARGET, scenario, null);
const second = await replayScenario(SYNC_TARGET, scenario, null);
const same = executionDigest(first) === executionDigest(second);
process.stdout.write(same ? 'the same' : firstDivergence(first, second));
