import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import {
  EmbeddedScreen,
  type EmbeddedScreenProps,
} from '@pkgs/ui-root-client-ts/embedded-screen';
import { createScreenSlot } from '@pkgs/ui-root-client-ts/screen-slot';
import { SpeakingAvatar } from '@pkgs/ui-root-client-ts/speaking-avatar';
import { useSpaceSessionStatus } from '@pkgs/ui-semantic-client-ts/semantic-session';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { BoardFit, type BoardFitProps } from '../board-fit/index';
import { GameBoardStage } from '../game-board-stage/index';
import { MoveRecord, type RecordedMove } from '../game-command/index';
import {
  createPlayback,
  type Playback,
  type Position,
  ReviewMoves,
  type WithMoments,
  type WithPace,
} from '../game-move-steps/index';
import styles from '../game-screen/game-screen.module.css';
import { GameScreen, useReplayHost } from '../game-screen/index';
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

type ReplayProps = Position &
  WithPace &
  WithMoments & {
    readonly title: JSX.Element;
    readonly description: JSX.Element;
    readonly players: JSX.Element;
    readonly board: JSX.Element;
    readonly moves: readonly RecordedMove[];
    readonly moveHeading: string;
    readonly actions: JSX.Element;
    readonly progress: JSX.Element;
    readonly guidance: (seek: Position['onSeek']) => JSX.Element;
    readonly analysis?: (seek: Position['onSeek']) => JSX.Element;
    readonly hasReview: boolean;
  };

function SharedControls(props: { children: JSX.Element }): JSX.Element {
  const session = useSpaceSessionStatus();
  return (
    <Show when={session} keyed fallback={props.children}>
      {(current) => (
        <fieldset class={styles['sharedControls']} disabled={current.readOnly}>
          {props.children}
        </fieldset>
      )}
    </Show>
  );
}

function ReplayParticipants(props: { children: JSX.Element }): JSX.Element {
  const players = createScreenSlot(() => props.children);
  return (
    <Show when={players.present()}>
      <SharedControls>{players.content()}</SharedControls>
    </Show>
  );
}

function createPausedSeek(props: Position, playback: Playback) {
  return (ply: number) => {
    playback.pause();
    props.onSeek(ply);
  };
}

export function Replay(props: ReplayProps): JSX.Element {
  useReplayHost();
  const playback = createPlayback();
  const pausedSeek = createPausedSeek(props, playback);
  return (
    <GameScreen
      screenId="game-replay"
      title={props.title}
      subtitle={props.description}
      actions={<SharedControls>{props.actions}</SharedControls>}
    >
      <FixedGameSession
        dataSet={{ 'game-replay': 'true' }}
        status={props.progress}
        statusSpokenOnly={props.hasReview}
        companion={
          <SharedControls>{props.guidance(pausedSeek)}</SharedControls>
        }
        actions={
          <Show when={props.moves.length > 0}>
            <SharedControls>
              <ReviewMoves
                playback={playback}
                pace={props.pace}
                moments={props.moments}
                source="replay"
                ply={props.ply}
                total={props.moves.length}
                onSeek={props.onSeek}
              />
              {props.analysis?.(pausedSeek)}
            </SharedControls>
          </Show>
        }
        history={
          <Show when={props.moves.length > 0}>
            <MoveRecord
              source="replay"
              current={props.ply}
              moves={props.moves}
              onSelect={pausedSeek}
              heading={props.moveHeading || undefined}
              ended
              dataSet={{ testid: 'game-history-review-moves' }}
            />
          </Show>
        }
      >
        {(information) => (
          <GameBoardStage
            information={information}
            players={<ReplayParticipants>{props.players}</ReplayParticipants>}
          >
            <SharedControls>{props.board}</SharedControls>
          </GameBoardStage>
        )}
      </FixedGameSession>
    </GameScreen>
  );
}
