import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import {
  EmbeddedScreen,
  type EmbeddedScreenProps,
} from '@pkgs/ui-root-client-ts/embedded-screen';
import { createScreenSlot } from '@pkgs/ui-root-client-ts/screen-slot';
import { SpeakingAvatar } from '@pkgs/ui-root-client-ts/speaking-avatar';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { BoardFit, type BoardFitProps } from '../board-fit/index';
import { GameBoardStage } from '../game-board-stage/index';
import { GameScreen } from '../game-screen/index';
import {
  FixedGameSession,
  GameSessionLayout,
} from '../game-session-layout/index';

export type GameReviewScreenProps = Pick<
  EmbeddedScreenProps,
  'screenId' | 'title' | 'subtitle' | 'dataSet' | 'nested'
> & {
  children: JSX.Element;
  timeline?: JSX.Element | undefined;
  actions?: JSX.Element | undefined;
  aside?: JSX.Element | undefined;
};

/** Review any completed round with the same stage and optional record rail. */
export function GameReviewScreen(props: GameReviewScreenProps): JSX.Element {
  const aside = createScreenSlot(() => props.aside);
  return (
    <EmbeddedScreen
      screenId={props.screenId}
      title={props.title}
      subtitle={props.subtitle}
      nested={props.nested}
      width={aside.present() ? 'full' : 'menu'}
      dataSet={{ component: 'GameReviewScreen', ...props.dataSet }}
    >
      <GameSessionLayout
        aside={aside.content()}
        status={props.timeline}
        actions={props.actions}
      >
        {props.children}
      </GameSessionLayout>
    </EmbeddedScreen>
  );
}

/** A full-screen review shares the live stage. Only embedded records use
 * the bounded inline board in their parent document. */
export function GameReviewStage(
  props: BoardFitProps & {
    nested?: boolean | undefined;
    companion?: JSX.Element;
    actions?: JSX.Element;
    steps?: JSX.Element;
  }
): JSX.Element {
  const { t } = useLingui();
  return (
    <Show
      when={!props.nested}
      fallback={
        <>
          {props.companion}
          {props.actions}
          <BoardFit {...props} height="bounded" />
        </>
      }
    >
      <FixedGameSession
        companion={
          props.companion ?? (
            <SpeakingAvatar
              message={t`Step through the moves. Can you spot the turning point?`}
              fixedHeight
              numberOfLines={3}
            />
          )
        }
        history={props.footer}
        actions={
          <>
            {props.steps}
            {props.actions}
          </>
        }
      >
        {(information) => (
          <GameBoardStage workspace information={information}>
            <BoardFit testId={props.testId} pointer={props.pointer}>
              {props.children}
            </BoardFit>
          </GameBoardStage>
        )}
      </FixedGameSession>
    </Show>
  );
}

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
        companion={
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
