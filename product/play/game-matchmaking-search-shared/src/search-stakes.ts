export const OPPONENT_STAKES_KEY = 'matchmaking/stakes';
export const PLAY_STAKES = ['casual', 'rated'] as const;
export type PlayStakes = (typeof PLAY_STAKES)[number];

export function askedStakes(asked: unknown): PlayStakes {
  return asked === 'rated' ? 'rated' : 'casual';
}
