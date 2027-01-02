import { OPPONENT_SEARCH_RADIUS } from './search-config';

export type OpponentSearchRange = {
  readonly radius: number;
  readonly maxRadius: number;
  readonly widest: boolean;
};

export function opponentSearchRange(seconds: number): OpponentSearchRange {
  const waited = Math.max(0, Math.floor(seconds));
  const radius = Math.min(
    OPPONENT_SEARCH_RADIUS.maxRadius,
    OPPONENT_SEARCH_RADIUS.baseRadius +
      waited * OPPONENT_SEARCH_RADIUS.radiusGrowthPerSecond
  );
  return {
    radius,
    maxRadius: OPPONENT_SEARCH_RADIUS.maxRadius,
    widest: radius >= OPPONENT_SEARCH_RADIUS.maxRadius,
  };
}
