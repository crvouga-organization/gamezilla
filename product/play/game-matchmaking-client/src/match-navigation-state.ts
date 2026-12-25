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
  readonly seatLeft?: boolean;
  readonly searchId?: string | undefined;
  readonly playing: boolean;
  readonly canCommand?: boolean;
  readonly online: boolean;
  readonly leaveAction: 'abort' | 'resign' | null;
  readonly manyPlayers: boolean;
  readonly resignMessage?: string | undefined;
  readonly stop: () => Promise<void>;
  readonly onBackFromBoard: (reset: boolean) => void;
  readonly submitLeave: (
    action: 'abort' | 'resign',
    id: string
  ) => Promise<boolean>;
};

function matchPlayingState(input: MatchNavigationInput) {
  const { game } = input;
  if (!game || !input.participant)
    return {
      phase: 'watching',
      leave: () => input.onBackFromBoard(true),
    } as const;
  if (game.outcome !== 'ongoing')
    return { phase: 'finished', id: game.id } as const;
  if (
    isDailyTimeControl(game.time_control) ||
    !input.leaveAction ||
    input.canCommand === false
  )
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
    resignMessage: input.resignMessage,
    submit: () => input.submitLeave(action, game.id),
  } as const;
}

export function matchNavigationState(input: MatchNavigationInput) {
  if (!input.playing) return { phase: 'setup' } as const;
  if (
    input.searching &&
    input.canCommand !== false &&
    (input.game?.outcome !== 'ongoing' || input.seatLeft === true)
  )
    return input.online
      ? ({
          phase: 'searching',
          ticket: input.searchId,
          stop: input.stop,
        } as const)
      : ({ phase: 'locked' } as const);
  return matchPlayingState(input);
}
