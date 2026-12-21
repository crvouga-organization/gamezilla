import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { PuzzleBoardFrame } from './puzzle-board-frame';
import { PuzzleLineMoves } from './puzzle-play-line-view';
import {
  PuzzleResultInfo,
  PuzzleResultStanding,
  PuzzleResultSummary,
} from './puzzle-play-result-view';
import type { PuzzleStageScreenViewProps } from './puzzle-play-screen-model';
import {
  EarlierPosition,
  PuzzleAllowance,
  PuzzleSolveActions,
} from './puzzle-play-solve-view';
import { puzzleShowsResult } from './puzzle-status-line';

/**
 * The puzzle's Play screen: the board, the line played (steppable in
 * place), and once the puzzle is over its result and what next, on one
 * frame so the board is never redrawn. A watcher gets the board, the
 * status line and the line only.
 */
export function PuzzleStageScreenView(
  props: PuzzleStageScreenViewProps
): JSX.Element {
  return (
    <Section purpose="stage" testId="chess-puzzle-play-screen">
      {props.probe}
      <PuzzleBoardFrame
        screenId="puzzle-stage"
        view={props}
        standing={
          <Show when={puzzleShowsResult(props)}>
            <PuzzleResultStanding attempt={props} />
          </Show>
        }
        lead={<PuzzleAllowance label={props.allowanceLabel} />}
        positionNotice={<EarlierPosition attempt={props} />}
        info={
          <Show when={puzzleShowsResult(props)}>
            <PuzzleResultInfo attempt={props} />
          </Show>
        }
        actions={
          <Show
            when={puzzleShowsResult(props)}
            fallback={
              <Show when={!props.spectator}>
                <PuzzleSolveActions attempt={props} />
              </Show>
            }
          >
            <PuzzleResultSummary attempt={props} />
          </Show>
        }
        timeline={<PuzzleLineMoves attempt={props} />}
      />
      {props.overlay}
    </Section>
  );
}
