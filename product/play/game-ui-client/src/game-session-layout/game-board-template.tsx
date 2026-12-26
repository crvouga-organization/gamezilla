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
  seatCount: number | undefined;
};

const Slots = createContext<BoardSlots>({
  information: undefined,
  deferBoard: false,
  seatCount: undefined,
});

export type GameBoardTemplateProps = Omit<FixedGameSessionProps, 'children'> & {
  /** Keep one GameBoardSurface mounted while the surrounding slots change. */
  children: JSX.Element;
  /** Reserve the compact player rail before a deferred board mounts. */
  seatCount?: number | undefined;
  /** Playfield waits for the command bar before mounting expensive game input. */
  deferBoard?: boolean | undefined;
};

/** The same stage for live games, spectators, results, review and learning.
 * Consumers own move permissions, clocks, game state and command handlers.
 * The surface can be nested inside a game's own providers.
 */
export function GameBoardTemplate(props: GameBoardTemplateProps): JSX.Element {
  return (
    <FixedGameSession
      {...props}
      dataSet={
        (props.seatCount ?? 0) >= 3
          ? { ...props.dataSet, 'seats-3plus': 'true' }
          : props.dataSet
      }
    >
      {(information) => (
        <Slots
          value={{
            information,
            get seatCount() {
              return props.seatCount;
            },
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
  return (
    <GameBoardStage
      {...props}
      seatCount={props.seatCount ?? slots.seatCount}
      information={slots.information}
    />
  );
}
