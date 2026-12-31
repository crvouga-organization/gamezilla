import { present } from '@platform/assert-shared/present';
import type {
  MatchmakingCapability,
  TurnGames,
} from '@platform/turn-game-shared/game-rules';
import type { MultiplayerRatingPool, TimeControl } from './time-control';
import {
  ADJUSTABLE_CLOCKS,
  DEFAULT_TIME_CONTROL,
  gameSpeed,
  TIME_CONTROLS,
  timeControlOf,
} from './time-control';

export type MatchChoice = {
  readonly id: string;
  readonly ratingPool: MultiplayerRatingPool;
  readonly clock: TimeControl | null;
};

export const OPPONENT_STAKES_KEY = 'matchmaking/stakes';
export const PLAY_STAKES = ['casual', 'rated'] as const;
export type PlayStakes = (typeof PLAY_STAKES)[number];

export function stakesOf(
  of: { readonly stakes?: string | null | undefined } | null | undefined
): PlayStakes {
  if (of == null || of.stakes === undefined || of.stakes === null)
    return 'rated';
  return of.stakes === 'rated' ? 'rated' : 'casual';
}

export function askedStakes(asked: unknown): PlayStakes {
  if (asked === undefined) return 'rated';
  if (typeof asked === 'string') return stakesOf({ stakes: asked });
  return 'casual';
}

export function agreedStakes(asked: readonly PlayStakes[]): PlayStakes {
  return asked.every((stakes) => stakes === 'rated') ? 'rated' : 'casual';
}

export function matchChoiceOf(
  id: string | null | undefined
): MatchChoice | null {
  if (id === null || id === undefined) return null;
  const clock = timeControlOf(id);
  if (clock !== null) return { id, ratingPool: clock.speed, clock };
  const parts = id.split('/');
  if (parts.length > 2 || parts.at(-1) !== 'play') return null;
  const namespace = parts.length === 2 ? `${parts[0]}/` : '';
  if (parts.length === 2 && parts[0] === '') return null;
  return { id, ratingPool: gameSpeed(namespace, 'game'), clock: null };
}

export function defaultMatchChoice(matched: MatchmakingCapability): string {
  return (
    matched.namespace +
    (matched.clockChoices === true ? DEFAULT_TIME_CONTROL : 'play')
  );
}

export function offeredMatchChoices(rules: TurnGames): readonly MatchChoice[] {
  return rules.games.flatMap((game) => {
    const matched = game.capabilities.matchmaking;
    if (matched === undefined) return [];
    const clocks =
      matched.clockChoices && matched.customIncrement
        ? ADJUSTABLE_CLOCKS
        : TIME_CONTROLS;
    const choices =
      matched.clockChoices === true
        ? [
            ...clocks.map((clock) => matched.namespace + clock.id),
            ...(matched.presets ?? []).map(
              (preset) => matched.namespace + preset.id
            ),
          ]
        : [defaultMatchChoice(matched)];
    return choices.map((id) => present(matchChoiceOf(id), 'matchChoiceOf(id)'));
  });
}

export function matchPresetPosition(rules: TurnGames, control: string) {
  const match = rules.capability(rules.forControl(control).id, 'matchmaking');
  if (!match?.clockChoices) return undefined;
  return match.presets?.find(
    (preset) => match.namespace + preset.id === control
  )?.position;
}
