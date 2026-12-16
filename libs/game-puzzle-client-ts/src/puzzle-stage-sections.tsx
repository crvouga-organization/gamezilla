import { solveStars } from '@libs/game-puzzle-shared-ts/puzzle-stars';
import { useOptionalTimers } from '@pkgs/clock-client-ts/solid';
import { PuzzleScore } from '@pkgs/game-board-ui-client-ts/composition';
import {
  type CompanionPrompt,
  Guidance,
} from '@pkgs/game-companion-client-ts/guidance';
import { Achievement } from '@pkgs/game-ui-client-ts/game-result/completion';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { useGameCuePort } from '@pkgs/turn-game-client-ts/game-cue-port';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Phrase } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { useSpaceSessionStatus } from '@pkgs/ui-semantic-client-ts/semantic-session';
import {
  Alert,
  Alerts,
  Failure,
} from '@pkgs/ui-semantic-client-ts/semantic-state';
import { Status } from '@pkgs/ui-semantic-client-ts/semantic-status';
import type { JSX } from '@solidjs/web';
import { createEffect, createSignal, Show } from 'solid-js';
import { ContentAttemptSaveStatus } from './content-attempt-progress-view';
import type { PuzzlePackStageScreenViewProps } from './puzzle-pack-stage-screen-view';

export function RulesChangedNotice(props: {
  readonly attempt: Pick<PuzzlePackStageScreenViewProps, 'rulesChanged'>;
}): JSX.Element {
  return (
    <Show when={props.attempt.rulesChanged}>
      <Alert
        severity="warning"
        dataSet={{ testid: 'content-attempt-rules-changed' }}
      >
        <Trans>
          This puzzle needs a version of the app with its rules. Your saved
          attempt stays kept; update the app to continue it.
        </Trans>
      </Alert>
    </Show>
  );
}

export function ChangeNotSaved(props: {
  readonly attempt: Pick<
    PuzzlePackStageScreenViewProps,
    'changeError' | 'onRetryChange'
  >;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Show when={props.attempt.changeError}>
      {(error) => (
        <Failure
          scope="section"
          title={t`Your change was not saved`}
          body={error()}
          retry={{
            onClick: props.attempt.onRetryChange,
            dataSet: { testid: 'content-retry-position' },
          }}
        />
      )}
    </Show>
  );
}

export function AttemptAlerts(props: {
  readonly attempt: PuzzlePackStageScreenViewProps;
}): JSX.Element {
  return (
    <>
      <RulesChangedNotice attempt={props.attempt} />
      <Alerts scope="page" lifetime="event">
        <ChangeNotSaved attempt={props.attempt} />
      </Alerts>
    </>
  );
}

function figuresText(props: PuzzlePackStageScreenViewProps): string {
  return (props.figures ?? [])
    .map((figure) => `${figure.label} ${figure.value}`)
    .join(' · ');
}

export function AttemptFacts(props: {
  readonly attempt: PuzzlePackStageScreenViewProps;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <>
      <Show when={props.attempt.pack}>
        {(pack) => (
          <Status
            meaning="neutral"
            label={t`${pack().position} of ${pack().total}`}
            dataSet={{ testid: 'puzzle-attempt-position' }}
          />
        )}
      </Show>
      <Show when={figuresText(props.attempt) !== ''}>
        <Phrase purpose="sequence" testId="puzzle-attempt-status-figures">
          {figuresText(props.attempt)}
        </Phrase>
      </Show>
      <ContentAttemptSaveStatus
        saving={props.attempt.saving}
        changeError={props.attempt.changeError}
        announceOnly
      />
    </>
  );
}

export function useStarChimes(
  stars: () => 1 | 2 | 3,
  ready: () => boolean,
  attemptId: () => string,
  playtest: () => boolean
): void {
  const timers = useOptionalTimers();
  const cues = useGameCuePort();
  const [fresh, setFresh] = createSignal(false);
  createEffect(attemptId, () => {
    setFresh(false);
  });
  createEffect(ready, (shown, previous) => {
    if (previous === false && shown) setFresh(true);
    else if (!shown) setFresh(false);
  });
  createEffect(
    () => (fresh() && !playtest() ? stars() : 0),
    (count) => {
      if (count <= 0 || !timers) return undefined;
      const handles = Array.from({ length: count }, (_, index) =>
        timers.setTimeout(() => cues.play('puzzle-correct'), index * 180)
      );
      return () => {
        for (const handle of handles) timers.clearTimeout(handle);
      };
    }
  );
}

export function SolvedCard(props: {
  readonly prompt: CompanionPrompt | undefined;
  readonly attempt: Pick<
    PuzzlePackStageScreenViewProps,
    'packComplete' | 'pack' | 'playtest' | 'hintsUsed'
  >;
}): JSX.Element {
  const { t } = useLingui();
  const stars = () => solveStars(props.attempt.hintsUsed ?? 0);
  const title = () =>
    props.attempt.packComplete === true ? t`Pack complete!` : t`Puzzle solved!`;
  return (
    <Achievement
      activity="puzzle"
      title={title()}
      titleId="puzzle-solved-title"
      testId="puzzle-solved"
      feedback={
        <>
          <Show when={!props.attempt.playtest}>
            <PuzzleScore stars={stars()} />
          </Show>
          <Guidance
            purpose="completion"
            prompt={props.prompt}
            message={
              props.attempt.packComplete && props.attempt.pack
                ? t`You finished every puzzle in ${props.attempt.pack.title}.`
                : props.attempt.playtest
                  ? t`You found it.`
                  : props.attempt.hintsUsed
                    ? t`Solve without hints to earn all three stars.`
                    : t`Three stars! You solved it without hints.`
            }
          />
        </>
      }
    />
  );
}

function OpenProgress(props: {
  readonly attempt: Pick<
    PuzzlePackStageScreenViewProps,
    'complete' | 'packComplete' | 'next' | 'onOpen'
  >;
}): JSX.Element {
  const { t } = useLingui();
  const lead = () =>
    props.attempt.complete &&
    !props.attempt.packComplete &&
    props.attempt.next === undefined;
  return (
    <Action
      purpose={lead() ? 'primary' : 'alternative'}
      label={lead() ? t`What next` : t`Progress`}
      task="review-progress"
      run={() => props.attempt.onOpen({ screen: 'progress' })}
      dataSet={{
        testid: 'content-open-progress',
        complete: String(props.attempt.complete),
      }}
    />
  );
}

export function SolvedPrimaryAction(props: {
  readonly attempt: PuzzlePackStageScreenViewProps;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Show
      when={props.attempt.packComplete}
      fallback={props.attempt.next ?? <OpenProgress attempt={props.attempt} />}
    >
      <Action
        label={t`Next pack`}
        task="advance"
        run={props.attempt.onNextPack ?? props.attempt.onReturnToLibrary}
        dataSet={{ testid: 'content-next-pack' }}
      />
    </Show>
  );
}

export function AttemptBoardActions(props: {
  readonly attempt: PuzzlePackStageScreenViewProps;
}): JSX.Element {
  return (
    <>
      {props.attempt.controls}
      <Show
        when={
          !props.attempt.complete ||
          props.attempt.packComplete ||
          props.attempt.next !== undefined
        }
      >
        <OpenProgress attempt={props.attempt} />
      </Show>
      <Show when={!props.attempt.complete}>{props.attempt.next}</Show>
    </>
  );
}

export function PuzzleProgressActions(props: {
  attempt: PuzzlePackStageScreenViewProps;
}) {
  const device = useSpaceSessionStatus();
  return (
    <Show when={!device?.readOnly}>
      {props.attempt.replay}
      <Show
        when={props.attempt.packComplete || props.attempt.next !== undefined}
      >
        <OpenProgress attempt={props.attempt} />
      </Show>
    </Show>
  );
}

type AttemptCompanionProps = {
  readonly solved: boolean;
  readonly description: string;
  readonly prompt: CompanionPrompt | undefined;
};

function usePackMessage(props: AttemptCompanionProps) {
  const { t } = useLingui();
  return () => {
    if (props.solved) return t`Puzzle solved! Review the board or keep going.`;
    const query = props.prompt?.query;
    switch (query?.['topic']) {
      case 'path-cut':
        return t`One path was cut. Which end still has room to go around?`;
      case 'pair-connected':
        return t`Pair connected. Check which ends have only one way out.`;
      case 'crate-home':
        return t`On target! Can you still get behind the other crates?`;
      case 'push':
        return t`Before pushing again, check where you can stand afterward.`;
      case 'word-accepted':
        return t`Word accepted. Look for a higher-scoring spot or bonus square.`;
      default:
        return (
          props.description.trim() ||
          t`Try a move. You can undo it or restart at any time.`
        );
    }
  };
}

export function AttemptCompanion(props: AttemptCompanionProps): JSX.Element {
  const message = usePackMessage(props);
  const mood = () => {
    if (props.solved) return 'pleased';
    if (props.prompt?.query['topic'] === 'path-cut') return 'concerned';
    return props.prompt?.query.concept === 'puzzleProgress'
      ? 'curious'
      : 'calm';
  };
  return (
    <Guidance
      purpose="puzzle"
      prompt={props.prompt}
      subject={undefined}
      waiting={false}
      message={message()}
      mood={mood()}
    />
  );
}
