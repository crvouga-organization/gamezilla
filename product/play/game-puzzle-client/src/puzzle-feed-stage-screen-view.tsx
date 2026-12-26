import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Audience } from '@product/game-ui-client/game-activity';
import type { JSX } from '@solidjs/web';
import { Match, Show, Switch } from 'solid-js';
import { PuzzleBoardFrame } from './puzzle-board-frame';
import { PuzzleLineMoves } from './puzzle-feed-play-line-view';
import {
  PuzzleResultInfo,
  PuzzleResultStanding,
  PuzzleResultSummary,
} from './puzzle-feed-play-result-view';
import type { PuzzleFeedStageScreenViewProps } from './puzzle-feed-play-screen-model';
import {
  EarlierPosition,
  PuzzleAllowance,
  PuzzleSolveActions,
} from './puzzle-feed-play-solve-view';
import { puzzleShowsResult } from './puzzle-status-line';

/**
 * The puzzle's Play screen: the board, the line played (steppable in
 * place), and once the puzzle is over its result and what next, on one
 * frame so the board is never redrawn. A watcher gets the board, the
 * status line and the line only.
 */
export function PuzzleFeedStageScreenView(
  props: PuzzleFeedStageScreenViewProps
): JSX.Element {
  return (
    <Section purpose="stage" testId="puzzle-feed-play-screen">
      {props.probe}
      <PuzzleBoardFrame
        screenId="puzzle-stage"
        view={props}
        standing={
          <Show when={puzzleShowsResult(props)}>
            <PuzzleResultStanding attempt={props} />
          </Show>
        }
        positionNotice={<EarlierPosition attempt={props} />}
        info={
          <Show when={!props.spectator}>
            <PuzzleAllowance label={props.allowanceLabel} />
            <Show when={puzzleShowsResult(props)}>
              <PuzzleResultInfo attempt={props} />
            </Show>
          </Show>
        }
        actions={
          <Switch fallback={<PuzzleSolveActions attempt={props} />}>
            <Match when={props.spectator}>
              <Section purpose="responses">
                <Audience subject="puzzle" />
                <PuzzleAllowance label={props.allowanceLabel} />
              </Section>
            </Match>
            <Match when={puzzleShowsResult(props)}>
              <PuzzleResultSummary attempt={props} />
            </Match>
          </Switch>
        }
        timeline={<PuzzleLineMoves attempt={props} />}
      />
      {props.overlay}
    </Section>
  );
}
