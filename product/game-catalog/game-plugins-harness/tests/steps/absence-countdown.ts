import { actorUi } from '@product/test-world-harness/actor-ui';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';
import { present } from '../present-value';

export const ABSENCE_COUNTDOWN = 'game-absence-countdown';
const DISPLAY_REFRESH_MS = 250;

export async function absenceCountdown(
  w: HarnessWorld,
  actor: string,
  maxSeconds: number
): Promise<string> {
  const shown = await w.s.until(
    async (s) => {
      const line = (await actorUi(s, actor)).get(ABSENCE_COUNTDOWN);
      return (await line.isVisible()) ? await line.text() : null;
    },
    {
      pred: (text) => text !== null && secondsLeft(text) <= maxSeconds,
      maxMs: DISPLAY_REFRESH_MS,
    }
  );
  return present(shown, `${actor}'s countdown`);
}

export function secondsLeft(countdown: string): number {
  const [, minutes, seconds] = present(
    /(\d+):(\d{2})\s*$/.exec(countdown),
    `the time left in "${countdown}"`
  );
  return Number(minutes) * 60 + Number(seconds);
}
