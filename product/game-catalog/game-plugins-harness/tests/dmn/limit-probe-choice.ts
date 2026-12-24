import { defaultMatchChoice } from '@product/game-matchmaking-shared/match-choice';
import type { MatchmakingCapability } from '@platform/turn-game-shared/game-rules';

export function limitProbeChoice(matchmaking: MatchmakingCapability): string {
  return defaultMatchChoice(matchmaking);
}
