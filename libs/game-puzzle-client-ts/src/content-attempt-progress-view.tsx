import { solveStars } from '@libs/game-puzzle-shared-ts/puzzle-stars';
import { ContentDifficultyChip } from '@libs/puzzle-publication-client-ts/content-chips';
import { PuzzleScore } from '@pkgs/game-board-ui-client-ts/composition';
import { GameInformation } from '@pkgs/game-ui-client-ts/game-activity';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Summary } from '@pkgs/ui-records-client-ts/summary';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import {
  Narrative,
  Phrase,
} from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Progress } from '@pkgs/ui-semantic-client-ts/semantic-session';
import { Alert } from '@pkgs/ui-semantic-client-ts/semantic-state';
import { Supplement } from '@pkgs/ui-semantic-client-ts/semantic-status';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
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
export function ContentAttemptSaveStatus(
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
    <Progress
      scope="item"
      name={t`Puzzle ${props.pack.position} of ${props.pack.total}`}
      fraction={props.pack.position / Math.max(1, props.pack.total)}
      dataSet={{ testid: 'puzzle-attempt-pack-track' }}
    />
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

function AttemptStars(props: {
  readonly attempt: PuzzlePackStageScreenViewProps;
}): JSX.Element {
  return (
    <Show
      when={
        !props.attempt.playtest &&
        !props.attempt.unopenable &&
        !props.attempt.rulesChanged
      }
    >
      <Section purpose="indication">
        <PuzzleScore stars={solveStars(props.attempt.hintsUsed ?? 0)} compact />
        <Narrative purpose="metadata">
          {props.attempt.complete ? (
            <Show
              when={props.attempt.hintsUsed}
              fallback={<Trans>Solved without hints</Trans>}
            >
              <Trans>Replay without hints to earn three stars.</Trans>
            </Show>
          ) : (
            <Trans>
              Solve without hints for three stars. One hint earns two stars, and
              more hints earn one.
            </Trans>
          )}
        </Narrative>
      </Section>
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
      <AttemptFigures attempt={props.attempt} />
      <AttemptStars attempt={props.attempt} />
      <ContentAttemptSaveStatus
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
 * `progress`: where the attempt stands (its place in its pack and the way
 * on, the game's figures, the save status, the completion), then the
 * earlier positions kept for it, and the way back to the board.
 */
export function ContentAttemptProgressView(props: {
  view: PuzzlePackStageScreenViewProps;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Section purpose="chapter" dataSet={{ testid: 'content-attempt-progress' }}>
      <AttemptPanel attempt={props.view} />
      {props.view.keptPositions}
      <Action
        scope="step"
        purpose="alternative"
        label={t`Done`}
        task="return-to-board"
        run={() => props.view.onOpen({ screen: 'attempt' })}
        dataSet={{ testid: 'content-return-board' }}
      />
    </Section>
  );
}
