import {
  chooseSpaceEnd,
  readInSpaceSettings,
  type SpaceEnd,
} from '@product/spaces-harness/space-bar-gestures';
import { Handles as H } from '@product/test-ids-shared/handles';
import type { Player } from '@product/walkthrough-harness/director';

const SETTLE_MS = 20_000;
const HANDLES = { stop: H.spaceStop, leave: H.spaceLeave } as const;

/** Space settings offers this way out of the space, and not the other one. */
export function seeSpaceEnd(p: Player, end: SpaceEnd): Promise<void> {
  return readInSpaceSettings(p.ui, SETTLE_MS, async () => {
    await p.see(HANDLES[end]);
    await p.absent(HANDLES[end === 'stop' ? 'leave' : 'stop']);
  });
}

/** Leaves from Space settings, confirming only when the app asks. */
export async function leaveSpace(p: Player): Promise<void> {
  if ((await chooseSpaceEnd(p.ui, 'leave', SETTLE_MS)) === 'confirming')
    await p.hit(H.spaceLeaveConfirm, H.spaceMutationDismiss);
}
