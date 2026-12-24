import { t } from '@lingui/core/macro';
import type { CompanionRemark } from '@platform/turn-game-shared/game-companion';

function cheer(topic: string, lines: readonly string[]): CompanionRemark {
  return {
    topic,
    tone: 'praise',
    mood: 'pleased',
    minimumTurns: 1,
    lines,
    once: true,
  };
}

function recovered(): CompanionRemark {
  return cheer('recovered', [
    t`Nice recovery. Back on steady ground.`,
    t`Calm reply. That stabilizes the position right away.`,
    t`Good response. You steadied the board nicely.`,
    t`Smart bounce back after a tricky spot.`,
  ]);
}

function foundHint(): CompanionRemark {
  return cheer('found hint', [
    t`That's the one. Nicely spotted.`,
    t`Yes. You worked out the whole idea.`,
    t`Exact move. Great follow-through.`,
  ]);
}

export const encouragement = { recovered, foundHint };
