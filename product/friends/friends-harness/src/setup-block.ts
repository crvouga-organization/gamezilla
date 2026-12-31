import { blockUserMutation } from '@product/friends-shared/block-user-mutation';
import {
  ensureActor,
  pollUntil,
  scenarioAction,
} from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { accountIdOf } from '@product/test-world-harness/identity';
import { runScopedCreateId } from '@product/test-world-harness/run-scope';
import {
  type DeviceMutationResult,
  type DeviceMutations,
  sendDeviceMutation,
} from '@product/test-world-harness/webview-mutations';

const VERDICT_MS = 5_000;

export type BlockSteps = {
  readonly accountOf: (actor: string) => Promise<string | null>;
  readonly ensureActor: (actor: string) => Promise<void>;
  readonly deviceOf: (actor: string) => DeviceMutations | undefined;
  readonly newBlockId: () => string;
  readonly pollVerdict: (
    probe: () => Promise<DeviceMutationResult | null>,
    description: string
  ) => Promise<DeviceMutationResult>;
};

function productBlockSteps(s: ProductHarness): BlockSteps {
  return {
    accountOf: (actor) => accountIdOf(s, actor),
    ensureActor: (actor) => ensureActor(s, actor),
    deviceOf: (actor) => s.actors.get(actor)?.mutations,
    newBlockId: () => runScopedCreateId(s)(),
    pollVerdict: (probe, description) =>
      pollUntil(s, probe, { maxMs: VERDICT_MS, description }),
  };
}

export async function runBlock(
  steps: BlockSteps,
  blocker: string,
  blocked: string
): Promise<void> {
  const userId = await steps.accountOf(blocked);
  if (userId === null) throw new Error(`${blocked} has no account to block`);
  await steps.ensureActor(blocker);
  const device = steps.deviceOf(blocker);
  if (device === undefined)
    throw new Error(`${blocker} has no launched device to block from`);
  const readVerdict = await sendDeviceMutation(device, blockUserMutation.name, {
    userId,
    blockId: steps.newBlockId(),
  });
  const verdict = await steps.pollVerdict(
    readVerdict,
    `${blocker}'s block of ${blocked}`
  );
  if (!verdict.ok)
    throw new Error(
      `${blocker} could not block ${blocked}: ${JSON.stringify(verdict.failures)}`
    );
}

export const setupBlock = scenarioAction({
  name: 'setupBlock',
  act: (s, blocker: string, blocked: string) =>
    runBlock(productBlockSteps(s), blocker, blocked),
});
