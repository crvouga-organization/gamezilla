import {
  PendingPlayfield,
  PlaySession,
} from '@pkgs/game-ui-client-ts/game-activity';
import type { JSX } from '@solidjs/web';
import type {
  MatchmakingScreenViewProps,
  MultiplayerBoardSlot,
} from './matchmaking-screen-view';
import { MultiplayerCommandsControl } from './matchmaking-stage-view';
import type { MultiplayerGameView } from './multiplayer-game-view';
import {
  type MultiplayerPlaceFrame,
  MultiplayerStagePlace,
} from './multiplayer-place-frame';

/**
 * A matched game waiting for its private setups: the person's own setup
 * to arrange and choose (or who is still getting ready, once they have,
 * and for a watcher), the board it will be played on, and one control that
 * opens the game's commands. The first move changes the stage.
 */
export function MatchmakingPrivateSetupView(
  props: MultiplayerPlaceFrame & {
    readonly title: string;
    /** The person's own setup, its commands and who is ready. */
    readonly setup: MatchmakingScreenViewProps['setup'];
    /** The seats around the board. */
    readonly board: MultiplayerBoardSlot | undefined;
    /** The line that says who is still getting ready. */
    readonly status: JSX.Element;
    readonly game: MultiplayerGameView;
    readonly onMenu: () => void;
  }
): JSX.Element {
  return (
    <MultiplayerStagePlace
      stage={props.stage}
      clock={props.clock}
      target={props.target}
      stakes={props.stakes}
      title={props.title}
    >
      <PlaySession
        task="preparation"
        notices={props.notices}
        status={props.setup?.status ?? props.status}
        commands={
          <>
            {props.setup?.actions}
            <MultiplayerCommandsControl
              game={props.game}
              stage={props.stage}
              onMenu={props.onMenu}
            />
          </>
        }
      >
        {props.board?.({ setup: props.setup?.board }) ?? (
          <PendingPlayfield preparation={props.setup?.board} />
        )}
      </PlaySession>
    </MultiplayerStagePlace>
  );
}
