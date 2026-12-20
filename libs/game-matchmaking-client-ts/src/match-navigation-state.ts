import type { MultiplayerGame } from '@libs/game-matchmaking-shared-ts/game-state';
import { isDailyTimeControl } from '@libs/game-matchmaking-shared-ts/time-control';

export type MatchNavigationInput = {
  readonly game: Pick<
    MultiplayerGame,
    'id' | 'outcome' | 'time_control'
  > | null;
  readonly stored: Pick<MultiplayerGame, 'outcome' | 'time_control'> | null;
  readonly participant: boolean;
  readonly searching: boolean;
  readonly searchId?: string | undefined;
  readonly playing: boolean;
  readonly online: boolean;
  readonly leaveAction: 'abort' | 'resign' | null;
  readonly manyPlayers: boolean;
  readonly stop: () => Promise<void>;
  readonly onBackFromBoard: (reset: boolean) => void;
  readonly submitLeave: (
    action: 'abort' | 'resign',
    id: string
  ) => Promise<boolean>;
};

function isLiveOngoing(
  game: Pick<MultiplayerGame, 'outcome' | 'time_control'> | null | undefined
): boolean {
  return game?.outcome === 'ongoing' && !isDailyTimeControl(game.time_control);
}

function matchPlayingState(input: MatchNavigationInput) {
  const { game } = input;
  if (!game || !input.participant)
    return {
      phase: 'watching',
      leave: () => input.onBackFromBoard(true),
    } as const;
  if (game.outcome !== 'ongoing')
    return { phase: 'finished', id: game.id } as const;
  if (isDailyTimeControl(game.time_control))
    return {
      phase: 'watching',
      leave: () => input.onBackFromBoard(false),
    } as const;
  const action = input.leaveAction;
  if (!input.online || !action) return { phase: 'locked' } as const;
  return {
    phase: 'playing',
    id: game.id,
    action,
    draw: input.manyPlayers,
    submit: () => input.submitLeave(action, game.id),
  } as const;
}

export function matchNavigationState(input: MatchNavigationInput) {
  if (!input.game && isLiveOngoing(input.stored))
    return { phase: 'locked' } as const;
  if (input.searching)
    return input.online
      ? ({
          phase: 'searching',
          ticket: input.searchId,
          stop: input.stop,
        } as const)
      : ({ phase: 'locked' } as const);
  if (!input.playing)
    return input.participant && isLiveOngoing(input.game)
      ? ({ phase: 'locked' } as const)
      : ({ phase: 'setup' } as const);
  return matchPlayingState(input);
}
