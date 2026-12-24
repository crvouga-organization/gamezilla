import {
  type ContentJourneyDevice,
  leaveContentStage,
} from '@product/game-puzzle-harness/content-journey-device';
import { openJourneyAttempt } from '@product/game-puzzle-harness/content-journey-playing';
import { refusePositionSave } from '@product/game-puzzle-harness/refuse-position-save';

export async function refuseStepSave(
  db: Parameters<typeof refusePositionSave>[0],
  step: () => Promise<void>
) {
  const restore = await refusePositionSave(db);
  try {
    await step();
  } finally {
    await restore();
  }
}
export async function reopenAttempt(device: ContentJourneyDevice, id: string) {
  await leaveContentStage(device);
  await openJourneyAttempt(device, id);
}
