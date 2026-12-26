import type { JSX } from '@solidjs/web';
import { createContext, useContext } from 'solid-js';
import {
  GameBoardStage,
  type GameBoardStageProps,
} from '../game-board-stage/index';
import {
  FixedGameSession,
  type FixedGameSessionProps,
} from './fixed-game-session';

type BoardSlots = {
  information: JSX.Element;
  deferBoard: boolean;
};

const Slots = createContext<BoardSlots>({
  information: undefined,
  deferBoard: false,
});

export type GameBoardTemplateProps = Omit<FixedGameSessionProps, 'children'> & {
  /** Keep one GameBoardSurface mounted while the surrounding slots change. */
  children: JSX.Element;
  /** Delay expensive game input until the command bar is ready. */
  deferBoard?: boolean | undefined;
};

/** The same stage for live games, spectators, results, review and learning.
 * Consumers own move permissions, clocks, game state and command handlers.
 * The surface can be nested inside a game's own providers.
 */
export function GameBoardTemplate(props: GameBoardTemplateProps): JSX.Element {
  return (
    <FixedGameSession {...props}>
      {(information) => (
        <Slots
          value={{
            information,
            get deferBoard() {
              return props.deferBoard === true;
            },
          }}
        >
          {props.children}
        </Slots>
      )}
    </FixedGameSession>
  );
}

export function useDeferredBoard(): boolean {
  return useContext(Slots).deferBoard;
}

/** Players and board tools share the template grid with status and history. */
export function GameBoardSurface(
  props: Omit<GameBoardStageProps, 'information' | 'preview' | 'previewLabel'>
): JSX.Element {
  const slots = useContext(Slots);
  return <GameBoardStage {...props} information={slots.information} />;
}
