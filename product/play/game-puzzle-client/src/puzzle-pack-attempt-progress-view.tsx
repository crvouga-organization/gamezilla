import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import {
  Progress,
  useSpaceSessionStatus,
} from '@platform/ui-semantic-client/semantic-session';
import { Alert } from '@platform/ui-semantic-client/semantic-state';
import { Supplement } from '@platform/ui-semantic-client/semantic-status';
import { PuzzleScore } from '@product/game-board-ui-client/composition';
import {
  solveStars,
  twoStarMoveLimit,
} from '@product/game-puzzle-shared/puzzle-stars';
import { GameInformation } from '@product/game-ui-client/game-activity';
import { ContentDifficultyChip } from '@product/puzzle-publication-client/content-chips';
import { Summary } from '@product/ui-records-client/summary';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { packSolvedLine } from './puzzle-pack-solved-line';
import type {
  ContentAttemptPack,
  PuzzlePackStageScreenViewProps,
} from './puzzle-pack-stage-screen-view';

function AttemptFigures(props: {
  readonly attempt: Pick<
    PuzzlePackStageScreenViewProps,
    'figuresPlacement' | 'figures'
  >;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Show
      when={
        props.attempt.figuresPlacement !== 'board' &&
        (props.attempt.figures?.length ?? 0) > 0
      }
    >
      <Summary
        state="ready"
        label={t`This attempt`}
        testId="puzzle-attempt-figures"
        figures={(props.attempt.figures ?? []).map((figure) => ({
          label: figure.label,
          value: figure.value,
        }))}
      />
    </Show>
  );
}

function completionSaved(props: PuzzlePackStageScreenViewProps): boolean {
  return (
    props.complete &&
    props.playtest !== true &&
    !props.saving &&
    !props.changeError
  );
}

/** Where the last change stands: saved, or still being saved. */
export function PuzzlePackAttemptSaveStatus(
  props: Pick<PuzzlePackStageScreenViewProps, 'saving' | 'changeError'> & {
    readonly announceOnly?: boolean | undefined;
  }
): JSX.Element {
  const { t } = useLingui();
  const settled = () => props.announceOnly === true;
  const line = (
    <Narrative
      purpose="metadata"
      update="event"
      dataSet={{ testid: 'content-position-save-status' }}
    >
      {props.saving
        ? t`Saving your position…`
        : props.changeError
          ? t`Your previous position is still saved on this device.`
          : t`Progress saved on this device.`}
    </Narrative>
  );
  return (
    <Show when={settled()} fallback={line}>
      <Supplement purpose="description">{line}</Supplement>
    </Show>
  );
}

function PackPlace(props: { pack: ContentAttemptPack }): JSX.Element {
  return (
    <Phrase purpose="citation" testId="puzzle-attempt-pack-place">
      <Trans>
        Puzzle {props.pack.position} of {props.pack.total} in {props.pack.title}
      </Trans>
    </Phrase>
  );
}

function PackTrack(props: { pack: ContentAttemptPack }): JSX.Element {
  const { t } = useLingui();
  return (
    <>
      <Progress
        scope="item"
        name={t`Puzzle ${props.pack.position} of ${props.pack.total}`}
        fraction={props.pack.position / Math.max(1, props.pack.total)}
        segments={props.pack.segments}
        dataSet={{ testid: 'puzzle-attempt-pack-track' }}
      />
      <Show when={props.pack.solved !== undefined}>
        <Narrative purpose="metadata" testId="puzzle-attempt-pack-solved">
          {packSolvedLine(props.pack.solved ?? 0, props.pack.total)}
        </Narrative>
      </Show>
    </>
  );
}

function MorePuzzles(props: {
  readonly attempt: Pick<
    PuzzlePackStageScreenViewProps,
    'complete' | 'playtest' | 'pack' | 'onReturnToLibrary'
  >;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Show
      when={
        props.attempt.complete &&
        !props.attempt.playtest &&
        (props.attempt.pack ?? null) === null
      }
    >
      <Section
        purpose="description"
        dataSet={{ testid: 'puzzle-attempt-way-on' }}
      >
        <Action
          purpose="primary"
          scope="step"
          label={t`More puzzles`}
          task="advance"
          run={() => props.attempt.onReturnToLibrary()}
          dataSet={{ testid: 'content-more-puzzles' }}
        />
      </Section>
    </Show>
  );
}

function AttemptCompletion(props: {
  readonly attempt: PuzzlePackStageScreenViewProps;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Show when={props.attempt.complete}>
      <Alert
        severity="neutral"
        dataSet={{ testid: 'content-attempt-complete' }}
      >
        <Narrative purpose="instruction">
          {props.attempt.playtest
            ? t`Playtest solved`
            : completionSaved(props.attempt)
              ? t`Completion saved`
              : t`Puzzle solved`}
        </Narrative>
        <Show when={props.attempt.playtest || completionSaved(props.attempt)}>
          <Narrative purpose="annotation">
            {props.attempt.playtest
              ? t`Return to the builder to validate and publish this puzzle.`
              : t`You can keep playing or choose another puzzle.`}
          </Narrative>
        </Show>
      </Alert>
    </Show>
  );
}

function SolvedBeforeNote(props: {
  readonly attempt: Pick<
    PuzzlePackStageScreenViewProps,
    'complete' | 'playtest' | 'solvedBefore'
  >;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <>
      <Show
        when={
          !props.attempt.complete &&
          !props.attempt.playtest &&
          props.attempt.solvedBefore === true
        }
      >
        <Narrative purpose="metadata" testId="content-attempt-solved-before">
          {t`Solved before. Your completion stays saved.`}
        </Narrative>
      </Show>
    </>
  );
}

function useMoveTargetCompletionMessage() {
  const { t } = useLingui();
  return (
    target: NonNullable<PuzzlePackStageScreenViewProps['moveTarget']>,
    hints: number
  ): string => {
    const overPar = target.moves > target.optimalMoves;
    if (overPar && hints > 0)
      return t`Solve in ${target.optimalMoves} moves or fewer without hints for all three stars.`;
    if (overPar)
      return t`Solved in ${target.moves} moves. Solve in ${target.optimalMoves} moves or fewer for three stars.`;
    return hints > 0
      ? t`Solve without hints to earn all three stars.`
      : t`Three stars! It can't be done in fewer moves.`;
  };
}

export function useSolvedMessage(props: {
  readonly attempt: Pick<
    PuzzlePackStageScreenViewProps,
    'packComplete' | 'pack' | 'playtest' | 'hintsUsed' | 'moveTarget'
  >;
}): () => string {
  const { t } = useLingui();
  const moveTargetMessage = useMoveTargetCompletionMessage();
  return () => {
    const { attempt } = props;
    if (attempt.packComplete && attempt.pack)
      return t`You finished every puzzle in ${attempt.pack.title}.`;
    if (attempt.playtest) return t`You found it.`;
    const hints = attempt.hintsUsed ?? 0;
    if (attempt.moveTarget) return moveTargetMessage(attempt.moveTarget, hints);
    return hints > 0
      ? t`Solve without hints to earn all three stars.`
      : t`Three stars! You solved it without hints.`;
  };
}

function useMoveTargetProgressMessage() {
  const { t } = useLingui();
  return (
    complete: boolean,
    target: NonNullable<PuzzlePackStageScreenViewProps['moveTarget']>,
    hints: number
  ): string => {
    if (!complete) {
      const twoStar = twoStarMoveLimit(target.optimalMoves);
      return t`Solve in ${target.optimalMoves} moves or fewer without hints for three stars, or within ${twoStar} moves for two.`;
    }
    const overPar = target.moves > target.optimalMoves;
    if (overPar && hints > 0)
      return t`Replay in ${target.optimalMoves} moves or fewer without hints to earn three stars.`;
    if (overPar)
      return t`Replay in ${target.optimalMoves} moves or fewer to earn three stars.`;
    return hints > 0
      ? t`Replay without hints to earn three stars.`
      : t`Perfect: the fewest moves possible, without hints`;
  };
}

function useStarsDescription(props: {
  readonly attempt: Pick<
    PuzzlePackStageScreenViewProps,
    'complete' | 'hintsUsed' | 'moveTarget'
  >;
}): () => string {
  const { t } = useLingui();
  const moveTargetMessage = useMoveTargetProgressMessage();
  return () => {
    const { attempt } = props;
    const hints = attempt.hintsUsed ?? 0;
    if (attempt.moveTarget)
      return moveTargetMessage(attempt.complete, attempt.moveTarget, hints);
    if (!attempt.complete)
      return t`Solve without hints for three stars. One hint earns two stars, and more hints earn one.`;
    return hints > 0
      ? t`Replay without hints to earn three stars.`
      : t`Solved without hints`;
  };
}

function AttemptStars(props: {
  readonly attempt: PuzzlePackStageScreenViewProps;
}): JSX.Element {
  const description = useStarsDescription(props);
  return (
    <Show
      when={
        !props.attempt.playtest &&
        !props.attempt.unopenable &&
        !props.attempt.rulesChanged
      }
    >
      <Section purpose="indication">
        <PuzzleScore
          stars={solveStars(
            props.attempt.hintsUsed ?? 0,
            false,
            props.attempt.moveTarget
          )}
          compact
        />
        <Narrative purpose="metadata">{description()}</Narrative>
      </Section>
    </Show>
  );
}

function AttemptBookmark(props: {
  readonly attempt: PuzzlePackStageScreenViewProps;
}): JSX.Element {
  const { t } = useLingui();
  const session = useSpaceSessionStatus();
  const id = () => props.attempt.attempt.id;
  const bookmarks = () =>
    !props.attempt.playtest &&
    !session?.following &&
    !session?.readOnly &&
    !session?.checking &&
    props.attempt.bookmarks?.available &&
    props.attempt.bookmarks;
  return (
    <Show when={bookmarks()}>
      {(marks) => (
        <Section purpose="commands">
          <Show when={marks().loadFailed() || marks().failed(id())}>
            <Alert severity="error">
              {marks().loadFailed()
                ? t`Couldn’t load bookmarks.`
                : t`Couldn’t update this bookmark. Try again.`}
            </Alert>
          </Show>
          <Show
            when={!marks().loadFailed()}
            fallback={
              <Action
                scope="item"
                purpose="alternative"
                label={t`Retry loading bookmarks`}
                run={() => marks().retry()}
                dataSet={{ testid: 'content-attempt-bookmark-retry' }}
              />
            }
          >
            <Action
              scope="item"
              purpose="alternative"
              disabled={!marks().ready()}
              label={marks().has(id()) ? t`Remove bookmark` : t`Bookmark`}
              run={() => marks().toggle(id())}
              dataSet={{ testid: 'content-attempt-bookmark' }}
            />
          </Show>
        </Section>
      )}
    </Show>
  );
}

function AttemptPanel(props: {
  readonly attempt: PuzzlePackStageScreenViewProps;
}): JSX.Element {
  return (
    <GameInformation
      topic="progress"
      subject={
        <Show when={props.attempt.pack} fallback={<Trans>This puzzle</Trans>}>
          {(pack) => <PackPlace pack={pack()} />}
        </Show>
      }
    >
      <Show when={props.attempt.pack}>
        {(pack) => <PackTrack pack={pack()} />}
      </Show>
      <Show when={props.attempt.attempt.difficulty}>
        {(difficulty) => (
          <Section purpose="indication" testId="puzzle-attempt-difficulty">
            <ContentDifficultyChip difficulty={difficulty()} />
          </Section>
        )}
      </Show>
      <Show
        when={(props.attempt.pack ?? null) !== null || props.attempt.playtest}
      >
        <Section
          purpose="description"
          dataSet={{ testid: 'puzzle-attempt-pack-actions' }}
        >
          {props.attempt.wayOn}
        </Section>
      </Show>
      <MorePuzzles attempt={props.attempt} />
      <AttemptFigures attempt={props.attempt} />
      <AttemptStars attempt={props.attempt} />
      <PuzzlePackAttemptSaveStatus
        saving={props.attempt.saving}
        changeError={props.attempt.changeError}
      />
      <Show when={props.attempt.playtest}>
        <Alert severity="neutral">
          <Trans>
            Playtest: this uses the real puzzle rules. It does not count toward
            personal or pack completion.
          </Trans>
        </Alert>
      </Show>
      <AttemptCompletion attempt={props.attempt} />
      <SolvedBeforeNote attempt={props.attempt} />
    </GameInformation>
  );
}

/**
 * `progress`: the way back to the board and the bookmark, then where the
 * attempt stands (its place in its pack, how much of the pack is solved and
 * the way on, the game's figures, the save status, the completion), then the
 * earlier positions kept for it. A solved puzzle on its own leads on to more
 * puzzles.
 */
export function PuzzlePackAttemptProgressView(props: {
  view: PuzzlePackStageScreenViewProps;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Section purpose="chapter" dataSet={{ testid: 'content-attempt-progress' }}>
      <Action
        scope="step"
        purpose="alternative"
        label={t`Back to puzzle`}
        task="return-to-board"
        run={() => props.view.onOpen({ screen: 'attempt' })}
        dataSet={{ testid: 'content-return-board' }}
      />
      <AttemptBookmark attempt={props.view} />
      <AttemptPanel attempt={props.view} />
      {props.view.keptPositions}
      {props.view.report}
    </Section>
  );
}
