import { SpeakingAvatar } from '@pkgs/ui-root-client-ts/speaking-avatar';
import type { JSX } from '@solidjs/web';
import { GameBoardStage } from './game-board-stage/index';
import { GameScreen } from './game-screen/index';
import { FixedGameSession } from './game-session-layout/index';

/** Practice and analysis have the same geometry as a live round. */
export function GamePracticeStage(props: {
  screenId: string;
  title: JSX.Element;
  facts?: JSX.Element;
  prompt?: JSX.Element;
  message: string;
  actions: JSX.Element;
  children: JSX.Element;
}): JSX.Element {
  return (
    <GameScreen
      screenId={props.screenId}
      title={props.title}
      facts={props.facts}
      keepTitle
    >
      <FixedGameSession
        coach={
          <SpeakingAvatar
            header={props.prompt}
            message={props.message}
            fixedHeight
            numberOfLines={3}
          />
        }
        actions={props.actions}
      >
        {(information) => (
          <GameBoardStage information={information}>
            {props.children}
          </GameBoardStage>
        )}
      </FixedGameSession>
    </GameScreen>
  );
}
