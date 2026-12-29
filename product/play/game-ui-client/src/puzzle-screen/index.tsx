import { createScrollStop } from '@platform/ui-client/scroll-frame';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { GameBoardStage } from '../game-board-stage/index';
import { GameScreen } from '../game-screen/index';
import { FixedGameSession } from '../game-session-layout/index';
import styles from './puzzle-screen.module.css';

export type PuzzleScreenProps = {
  screenId: string;
  /** Width-driven boards read their fitted width from the board slot. */
  boardSizing?: 'fit' | 'width' | undefined;
  /**
   * The screen's title, as every game screen opens (`ScreenIntro`): above
   * the board and its panel when wide, at the top of a phone's column, so
   * the mode is named on every size.
   */
  title?: JSX.Element | undefined;
  /**
   * Short facts on the title's own line, after it (the run so far, as
   * badges), as a game screen's title carries its facts; they wrap
   * under the title only when the line is too short.
   */
  facts?: JSX.Element | undefined;
  /** Feed choices and the companion stay above the play surface. */
  header?: JSX.Element | undefined;
  /**
   * One line of the puzzle's state under the companion (the moves so far,
   * the rating a result made), in a row of one fixed height, so the board
   * under it never moves when it changes. `true` reserves the row empty.
   */
  info?: JSX.Element | undefined;
  children: JSX.Element;
  /** Width / height; rectangular boards fit the same well. Defaults to 1. */
  boardAspectRatio?: number | undefined;
  legend?: JSX.Element | undefined;
  timeline?: JSX.Element | undefined;
  actions?: JSX.Element | undefined;

  /** Announcements, completion feedback, and optional dialogs. */
  overlay?: JSX.Element | undefined;
  dataSet?: ComponentDataSet | undefined;
};

function requireBoardAspectRatio(value: number | undefined): number {
  const ratio = value ?? 1;
  if (!Number.isFinite(ratio) || ratio <= 0) {
    throw new RangeError('Board aspect ratio must be finite and positive');
  }
  return ratio;
}

/** A puzzle supplies the same companion, record, board and commands as any game. */
export function PuzzleScreen(props: PuzzleScreenProps): JSX.Element {
  const infoScroll = createScrollStop();
  return (
    <GameScreen
      screenId={props.screenId}
      title={props.title}
      headingComponent="PuzzleTitle"
      facts={props.facts}
      keepTitle
      dataSet={{
        component: 'PuzzleScreen',
        'puzzle-screen': '',
        ...props.dataSet,
      }}
    >
      <FixedGameSession
        dataSet={{ 'puzzle-attempt': 'true' }}
        companion={<div data-component="PuzzleHeader">{props.header}</div>}
        history={
          <div class={styles['record']}>
            <Show when={props.info !== undefined}>
              <div
                class={styles['info']}
                data-component="PuzzleInfo"
                ref={infoScroll.ref}
                tabindex={infoScroll.tabIndex()}
              >
                {props.info}
              </div>
            </Show>
            <div data-component="PuzzleLegend">{props.legend}</div>
            <div data-component="PuzzleTimeline">{props.timeline}</div>
          </div>
        }
        commandBar={<div data-component="PuzzleActions">{props.actions}</div>}
      >
        {(information) => (
          <GameBoardStage
            information={information}
            workspace
            overlay={props.overlay}
          >
            <div
              class={styles['board']}
              data-component="PuzzleBoard"
              style={{
                '--ui-play-aspect-ratio': requireBoardAspectRatio(
                  props.boardAspectRatio
                ),
              }}
            >
              {props.children}
            </div>
          </GameBoardStage>
        )}
      </FixedGameSession>
    </GameScreen>
  );
}
