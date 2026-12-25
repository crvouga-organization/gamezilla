import type { MatchmakingCapability } from '@platform/turn-game-shared/game-rules';
import { defaultMatchChoice } from '@product/game-matchmaking-shared/match-choice';

export function limitProbeChoice(matchmaking: MatchmakingCapability): string {
  return defaultMatchChoice(matchmaking);
}
