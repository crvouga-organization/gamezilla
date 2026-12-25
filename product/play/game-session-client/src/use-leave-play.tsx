import { useLingui } from '@platform/lingui-solid-client/macro';
import { isArenaResignation } from '@product/game-session-shared/arena-fixture';
import {
  type GameSession,
  gameSessionAwaitingSetup,
  gameSessionPersonSide,
} from '@product/game-session-shared/game-session-state';
import { usePlayNavigation } from '@product/spaces-client/game-stage-back';
import { useSpaceRoomSelector } from '@product/spaces-client/use-space-room-selector';
import { framePlays } from './session-screen-view';
import {
  followsSessionResult,
  type GameSessionScreenModel,
} from './use-game-session-screen';

function activeLeaveState(
  game: GameSession,
  myId: string,
  actions: {
    readonly cancel: (() => Promise<boolean>) | undefined;
    readonly resign: () => Promise<boolean>;
    readonly canResign: boolean;
    readonly draw: boolean;
    readonly resignMessage: string | undefined;
    readonly leave: () => void;
  }
) {
  if (gameSessionAwaitingSetup(game) && actions.cancel !== undefined)
    return {
      phase: 'playing',
      id: game.id,
      action: 'abort',
      submit: actions.cancel,
    } as const;
  if (actions.canResign)
    return {
      phase: 'playing',
      id: game.id,
      action: 'resign',
      draw: actions.draw,
      resignMessage: actions.resignMessage,
      submit: actions.resign,
    } as const;
  return gameSessionPersonSide(game, myId) === null
    ? ({ phase: 'watching', leave: actions.leave } as const)
    : ({ phase: 'locked' } as const);
}

export function useLeavePlay(
  model: Pick<GameSessionScreenModel, 'current' | 'resignCurrent' | 'myId'> & {
    readonly cancelCurrent?: (gameId: string) => Promise<boolean>;
  },
  canResign: () => boolean,
  backFromBoard: (personal: boolean) => void,
  options?: {
    setupBack?: () => void;
    draw?: () => boolean;
    canCancel?: () => boolean;
    close?: (id: string) => void;
  }
) {
  const { t } = useLingui();
  const withdraws = useSpaceRoomSelector((state) =>
    isArenaResignation(state, model.current())
  );
  const resignMessage = () => {
    if (withdraws())
      return t`Resigning withdraws you from this Arena. This game is void and no one earns points for it. You keep your previous points.`;
    return options?.draw?.() === true
      ? t`The game ends for everyone and nobody wins.`
      : undefined;
  };
  const navigation = usePlayNavigation(
    () => {
      const game = model.current();
      if (!game || !framePlays(game.status)) return { phase: 'setup' };
      const leave = () => backFromBoard(true);
      if (followsSessionResult(game, model.myId()))
        return { phase: 'watching', leave };
      if (game.status !== 'active') return { phase: 'finished', id: game.id };
      const cancelCurrent = model.cancelCurrent;
      return activeLeaveState(game, model.myId(), {
        cancel:
          options?.canCancel?.() === true && cancelCurrent !== undefined
            ? () => cancelCurrent(game.id)
            : undefined,
        resign: () => model.resignCurrent(game.id),
        canResign: canResign(),
        draw: options?.draw?.() ?? false,
        resignMessage: resignMessage(),
        leave,
      });
    },
    {
      menu: () => backFromBoard(false),
      setupBack: options?.setupBack,
      ...(options?.close === undefined ? {} : { close: options.close }),
    }
  );
  return { ...navigation, resignMessage };
}
