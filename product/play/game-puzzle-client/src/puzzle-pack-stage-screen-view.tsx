import { createSteadyEffect } from '@platform/clock-client/steady';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import type { PuzzleMoveTarget } from '@platform/turn-game-shared/game-puzzle-packs';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import {
  Activity,
  type ProgressSegmentState,
  useSpaceSessionStatus,
} from '@platform/ui-semantic-client/semantic-session';
import type { DenialView } from '@platform/ui-semantic-client/semantic-state';
import {
  Alert,
  Alerts,
  Failure,
  Loading,
} from '@platform/ui-semantic-client/semantic-state';
import { Status } from '@platform/ui-semantic-client/semantic-status';
import { PuzzleScore } from '@product/game-board-ui-client/composition';
import { Guidance } from '@product/game-companion-client/guidance';
import { PuzzleFinish } from '@product/game-companion-client/puzzle-tasks';
import { solveStars } from '@product/game-puzzle-shared/puzzle-stars';
import {
  Audience,
  GameActivity,
  Playfield,
  PlaySession,
  useResultReveal,
} from '@product/game-ui-client/game-activity';
import { Achievement } from '@product/game-ui-client/game-result/completion';
import type { PuzzlePackAttemptPlace } from '@product/puzzle-draft-client/content-places';
import type { PuzzlePacksFrame } from '@product/puzzle-draft-client/puzzle-packs-client';
import {
  ContentDenied,
  ContentUnavailable,
} from '@product/puzzle-publication-client/content-unavailable';

import type { JSX } from '@solidjs/web';
import { createSignal, Match, Show, Switch } from 'solid-js';
import type { useAttemptBookmarks } from './attempt-bookmarks';
import { AttemptCompanion } from './puzzle-pack-attempt-companion';
import { attemptStatusLine } from './puzzle-pack-attempt-figures';
import {
  PuzzlePackAttemptProgressView,
  PuzzlePackAttemptSaveStatus,
  useSolvedMessage,
} from './puzzle-pack-attempt-progress-view';
import {
  type AttemptScorecard,
  perfectSolve,
  ScorecardFigures,
} from './puzzle-pack-attempt-scorecard';
import type { AttemptDaily } from './use-attempt-daily';
import type { AttemptPrompt } from './use-puzzle-pack-attempt-cues';

export type PuzzlePackAttemptStatus = 'loading' | 'gone' | 'missing' | 'ready';

export type PuzzlePackAttemptSummary = {
  readonly id: string;
  readonly sourceId: string;
  readonly packRevisionId: string | null;
  readonly title: string;
  readonly difficulty: string;
  readonly description: string;
};

export type ContentAttemptPack = {
  readonly title: string;
  readonly position: number;
  readonly total: number;
  readonly solved?: number | undefined;
  readonly segments?: readonly ProgressSegmentState[] | undefined;
};

export type AttemptFigure = {
  readonly key: string;
  readonly label: string;
  readonly value: string;
};

export type PuzzlePackStageScreenViewProps = {
  readonly status: PuzzlePackAttemptStatus;
  readonly prompt?: AttemptPrompt | undefined;
  /** Set when the person may not change this attempt. */
  readonly denial?: DenialView | undefined;
  /** The small screen shown: the board, or where the attempt stands. */
  readonly place: PuzzlePackAttemptPlace;
  readonly onOpen: (place: PuzzlePackAttemptPlace) => void;
  readonly attempt: PuzzlePackAttemptSummary;
  readonly bookmarks?: ReturnType<typeof useAttemptBookmarks> | undefined;
  /** The pack this attempt is played from; absent for a puzzle on its own. */
  readonly pack?: ContentAttemptPack | null | undefined;
  /** A private playtest of a draft: it counts toward no completion. */
  readonly playtest: boolean;
  /** The last change is still being saved. */
  readonly saving: boolean;
  /** Why the last change was not saved; the earlier position is kept. */
  readonly changeError: string | null;
  readonly complete: boolean;
  readonly hintUnavailable?: boolean | undefined;
  readonly hintsUsed?: number | undefined;
  readonly moveTarget?: PuzzleMoveTarget | null | undefined;
  /** True when completing this attempt finishes every puzzle in the pack. */
  readonly packComplete?: boolean | undefined;
  /**
   * A completion of this puzzle is already saved. Once the board is played
   * away from solved (a restart, an undo), the panel says so quietly
   * instead of repeating the full completion message.
   */
  readonly solvedBefore?: boolean | undefined;
  /** How the solve compares with the person's best and the best possible. */
  readonly scorecard?: AttemptScorecard | undefined;
  /** Set when this puzzle is, or once was, a daily puzzle. */
  readonly daily?: AttemptDaily | null | undefined;
  /** Published under rules this app version does not have. */
  readonly rulesChanged: boolean;
  /** The saved position cannot be projected onto the board. */
  readonly unopenable: boolean;
  /** The puzzle itself cannot be read, so restarting cannot help either. */
  readonly unreadable?: boolean | undefined;
  /** `attempt`: the game's player on the attempt's position. */
  readonly player?: JSX.Element;
  /** `attempt`: undo / redo and restart. */
  readonly controls?: JSX.Element;
  readonly replay?: JSX.Element;
  /**
   * `attempt`: once solved, straight onto the pack's next unfinished
   * puzzle, or to the next pack once this one is finished; the bar's one
   * filled command when set.
   */
  readonly next?: JSX.Element;
  /** `attempt`: the player's quieter aids, under its commands. */
  readonly support?: JSX.Element;
  /**
   * `progress`: the attempt's way on — a pack puzzle's next puzzle and its
   * overview, a playtest's way back to its builder.
   */
  readonly wayOn?: JSX.Element;
  /** `progress`: earlier kept continuations to choose from. */
  readonly keptPositions?: JSX.Element;
  readonly report?: JSX.Element;
  /**
   * The game's own figures for where the attempt stands, shown as one
   * sentence (`2 of 5 pairs joined, 52% filled`); empty when it gives none.
   */
  readonly figures?: readonly AttemptFigure[] | undefined;
  readonly figuresPlacement?: PuzzlePacksFrame['figuresPlacement'];
  /** The attempt's confirmation dialogs, kept whichever place is shown. */
  readonly confirms?: JSX.Element;
  /** True when a space guest is spectating the host's live attempt. */
  readonly spectating?: boolean | undefined;
  readonly onRetryChange: () => void;
  readonly onNextPack?: (() => void) | undefined;
  readonly onOpenPack?: (() => void) | undefined;
  readonly onReturnToLibrary: () => void;
};

function RulesChangedNotice(props: {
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

function ChangeNotSaved(props: {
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

function BoardNotices(props: {
  readonly attempt: PuzzlePackStageScreenViewProps;
  readonly readOnly: boolean;
}): JSX.Element {
  return (
    <>
      <ChangeNotSaved attempt={props.attempt} />
      <Show
        when={
          !props.readOnly &&
          !props.attempt.complete &&
          props.attempt.hintUnavailable
        }
      >
        <Alert severity="info" dataSet={{ testid: 'content-hint-unavailable' }}>
          <Trans>No hint for this position. Try a different move.</Trans>
        </Alert>
      </Show>
    </>
  );
}

function AttemptAlerts(props: {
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

function AttemptFacts(props: {
  readonly attempt: PuzzlePackStageScreenViewProps;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <>
      <Show when={props.attempt.spectating}>
        <Audience subject="puzzle" />
      </Show>
      <Show when={props.attempt.pack}>
        {(pack) => (
          <Status
            meaning="neutral"
            label={t`${pack().position} of ${pack().total}`}
            dataSet={{ testid: 'puzzle-attempt-position' }}
          />
        )}
      </Show>
      <Show when={attemptStatusLine(props.attempt.figures ?? [])}>
        {(standing) => (
          <Phrase purpose="sequence" testId="puzzle-attempt-status-figures">
            {standing()}
          </Phrase>
        )}
      </Show>
      <PuzzlePackAttemptSaveStatus
        saving={props.attempt.saving}
        changeError={props.attempt.changeError}
        announceOnly
      />
    </>
  );
}

function SolvedCard(props: {
  readonly prompt: AttemptPrompt | undefined;
  readonly attempt: Pick<
    PuzzlePackStageScreenViewProps,
    | 'packComplete'
    | 'pack'
    | 'playtest'
    | 'hintsUsed'
    | 'moveTarget'
    | 'scorecard'
    | 'daily'
  >;
}): JSX.Element {
  const { t } = useLingui();
  const title = () => {
    const { packComplete, moveTarget, hintsUsed } = props.attempt;
    if (packComplete === true) return t`Pack complete!`;
    return perfectSolve(moveTarget, hintsUsed ?? 0)
      ? t`Perfect!`
      : t`Puzzle solved!`;
  };
  const message = useSolvedMessage(props);
  return (
    <Achievement
      activity="puzzle"
      title={title()}
      titleId="puzzle-solved-title"
      testId="puzzle-solved"
      feedback={
        <>
          <Show when={!props.attempt.playtest}>
            <PuzzleScore
              stars={solveStars(
                props.attempt.hintsUsed ?? 0,
                false,
                props.attempt.moveTarget
              )}
            />
          </Show>
          <Show when={!props.attempt.playtest && props.attempt.scorecard}>
            {(scorecard) => <ScorecardFigures scorecard={scorecard()} />}
          </Show>
          <Guidance
            purpose="completion"
            prompt={props.prompt?.hintMessage ? undefined : props.prompt}
            message={props.prompt?.hintMessage ?? message()}
          />
          <Show when={props.attempt.daily}>
            {(daily) => (
              <Narrative purpose="metadata" testId="puzzle-solved-daily">
                {daily().line}
              </Narrative>
            )}
          </Show>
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
    <Show when={lead() ? 'lead' : 'quiet'} keyed>
      {(face) => (
        <Action
          purpose={face === 'lead' ? 'primary' : 'alternative'}
          label={face === 'lead' ? t`What next` : t`Progress`}
          task="review-progress"
          run={() => props.attempt.onOpen({ screen: 'progress' })}
          dataSet={{
            testid: 'content-open-progress',
            complete: String(props.attempt.complete),
          }}
        />
      )}
    </Show>
  );
}

function Unopenable(props: {
  readonly attempt: Pick<
    PuzzlePackStageScreenViewProps,
    'unreadable' | 'onOpenPack'
  >;
}): JSX.Element {
  const { t } = useLingui();
  const action = () => {
    const run = props.attempt.unreadable && props.attempt.onOpenPack;
    return run ? { label: t`Pack overview`, run } : undefined;
  };
  return (
    <Alert severity="error" action={action()}>
      <Show
        when={props.attempt.unreadable === true}
        fallback={
          <Trans>
            This saved position cannot be opened. Open Progress to choose
            another saved position, or restart the puzzle. What you played
            before stays saved.
          </Trans>
        }
      >
        <Trans>This puzzle cannot be opened. Your progress stays saved.</Trans>
        <Show when={!action()}>
          {' '}
          <Trans>Go back to choose another puzzle.</Trans>
        </Show>
      </Show>
    </Alert>
  );
}

function attemptDataSet(props: PuzzlePackStageScreenViewProps) {
  return {
    testid: 'content-attempt',
    attemptid: props.attempt.id,
    sourceid: props.attempt.sourceId,
    packrevisionid: props.attempt.packRevisionId ?? '',
    place: props.place.screen,
  };
}

function SolvedPrimaryAction(props: {
  readonly attempt: PuzzlePackStageScreenViewProps;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Show
      when={props.attempt.packComplete}
      fallback={props.attempt.next ?? <OpenProgress attempt={props.attempt} />}
    >
      <Action
        purpose="primary"
        label={t`Next pack`}
        task="advance"
        run={props.attempt.onNextPack ?? props.attempt.onReturnToLibrary}
        dataSet={{ testid: 'content-next-pack' }}
      />
    </Show>
  );
}

function AttemptBoardActions(props: {
  readonly attempt: PuzzlePackStageScreenViewProps;
}): JSX.Element {
  return (
    <>
      {props.attempt.controls}
      <OpenProgress attempt={props.attempt} />
    </>
  );
}

function PuzzleProgressActions(props: {
  attempt: PuzzlePackStageScreenViewProps;
}) {
  const { t } = useLingui();
  const device = useSpaceSessionStatus();
  return (
    <Show when={!device?.readOnly && !props.attempt.spectating}>
      {props.attempt.replay}
      <Show when={props.attempt.daily}>
        {(daily) => (
          <Action
            purpose="alternative"
            label={t`Share result`}
            disabled={daily().onShare === undefined}
            run={() => daily().onShare?.()}
            dataSet={{ testid: 'puzzle-solved-share' }}
          />
        )}
      </Show>
      <Show
        when={props.attempt.packComplete || props.attempt.next !== undefined}
      >
        <OpenProgress attempt={props.attempt} />
      </Show>
    </Show>
  );
}

type StageSessionProps = {
  readonly attempt: PuzzlePackStageScreenViewProps;
  readonly resultDismissed: boolean;
  readonly onResultDismissedChange: (dismissed: boolean) => void;
};

function useAttemptPrompts(props: StageSessionProps) {
  const solved = () => props.attempt.complete && !props.attempt.unopenable;
  const device = useSpaceSessionStatus();
  const readOnly = () =>
    props.attempt.spectating === true || device?.readOnly === true;
  const prompt = () =>
    readOnly() || props.attempt.rulesChanged || props.attempt.unopenable
      ? undefined
      : props.attempt.prompt;
  const showingResult = () => solved() && !props.resultDismissed;
  const board = () => (showingResult() ? undefined : prompt());
  const result = () => {
    const current = showingResult() ? prompt() : undefined;
    return current?.hintMessage || current?.query.concept === 'puzzleSolved'
      ? current
      : undefined;
  };
  return { solved, readOnly, board, result };
}

function AttemptStageSession(props: StageSessionProps): JSX.Element {
  const { solved, readOnly, board, result } = useAttemptPrompts(props);
  const reveal = useResultReveal(solved);
  return (
    <PlaySession
      task="puzzle"
      companion={
        <AttemptCompanion
          solved={solved()}
          description={props.attempt.attempt.description}
          prompt={board()}
          spectating={props.attempt.spectating}
          blocked={
            readOnly() || props.attempt.rulesChanged || props.attempt.unopenable
          }
        />
      }
      history={<Show when={!readOnly()}>{props.attempt.support}</Show>}
      packComplete={props.attempt.packComplete === true}
      notices={<BoardNotices attempt={props.attempt} readOnly={readOnly()} />}
      acknowledged={props.resultDismissed}
      onAcknowledge={props.onResultDismissedChange}
      outcome={
        <Show when={reveal()}>
          <SolvedCard prompt={result()} attempt={props.attempt} />
        </Show>
      }
      next={
        <Show when={solved() && !readOnly()}>
          <SolvedPrimaryAction attempt={props.attempt} />
        </Show>
      }
      commands={
        props.attempt.spectating ? (
          <Narrative
            purpose="guidance"
            meaning="inactive"
            testId="content-attempt-watching"
          >
            <Trans>You're watching. The host leads this puzzle.</Trans>
          </Narrative>
        ) : readOnly() ? undefined : (
          <AttemptBoardActions attempt={props.attempt} />
        )
      }
      progress={<PuzzleProgressActions attempt={props.attempt} />}
    >
      <Playfield
        source="puzzle"
        rules={<RulesChangedNotice attempt={props.attempt} />}
      >
        <Show
          when={!props.attempt.unopenable}
          fallback={<Unopenable attempt={props.attempt} />}
        >
          <PuzzleFinish flashing={solved() && !reveal()}>
            {props.attempt.player}
          </PuzzleFinish>
        </Show>
      </Playfield>
    </PlaySession>
  );
}

function AttemptStage(props: StageSessionProps): JSX.Element {
  return (
    <GameActivity
      activity="puzzle"
      objective={props.attempt.attempt.description}
      name={props.attempt.attempt.title}
      facts={<AttemptFacts attempt={props.attempt} />}
      attempt={props.attempt.attempt}
      place={props.attempt.place.screen}
    >
      <AttemptStageSession
        attempt={props.attempt}
        resultDismissed={props.resultDismissed}
        onResultDismissedChange={props.onResultDismissedChange}
      />
    </GameActivity>
  );
}

function AttemptProgress(props: {
  readonly attempt: PuzzlePackStageScreenViewProps;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Activity
      purpose="report"
      route="puzzle-pack-stage-progress"
      title={props.attempt.attempt.title}
      description={t`Your progress`}
      dataSet={attemptDataSet(props.attempt)}
    >
      <AttemptAlerts attempt={props.attempt} />
      <PuzzlePackAttemptProgressView view={props.attempt} />
    </Activity>
  );
}

function AttemptUnavailable(props: {
  gone: boolean;
  onReturnToLibrary: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <ContentUnavailable
      cause={props.gone ? 'gone' : 'missing'}
      title={
        props.gone
          ? t`This attempt is no longer here`
          : t`This puzzle has not reached this device`
      }
      onReturnToLibrary={props.onReturnToLibrary}
    />
  );
}

function useSolvedDialogMemory(props: PuzzlePackStageScreenViewProps) {
  const [dismissed, setDismissed] = createSignal(false);
  createSteadyEffect(
    () => props.attempt.id,
    (_id, previousId) => {
      if (previousId !== undefined) setDismissed(false);
    }
  );
  createSteadyEffect(
    () => props.complete,
    (complete) => {
      if (!complete) setDismissed(false);
    }
  );
  createSteadyEffect(
    () => props.place.screen === 'progress' && props.complete,
    (viewedProgress) => {
      if (viewedProgress) setDismissed(true);
    }
  );
  return [dismissed, setDismissed] as const;
}

/**
 * A saved attempt at a published puzzle or a private playtest,
 * presentational, as two small screens. `attempt` is the stage: the
 * puzzle's title and difficulty, what it asks, the game's player on the
 * saved position, the save status as its one status line, undo, redo and
 * restart, and one control onward. `progress` is where the attempt stands:
 * its place in its pack (each puzzle solved, this one or not yet, and how
 * many are solved) and the next puzzle, or more puzzles once a puzzle on
 * its own is solved, the game's figures, the save status, the completion,
 * and the kept positions. A change that was not
 * saved and rules this app lacks are said on both — or loading, denied,
 * gone and not-on-this-device states. Player, commands and dialogs arrive as slots.
 */
export function PuzzlePackStageScreenView(
  props: PuzzlePackStageScreenViewProps
): JSX.Element {
  const [resultDismissed, setResultDismissed] = useSolvedDialogMemory(props);
  return (
    <Switch>
      <Match when={props.status === 'loading'}>
        <Loading scope="page" />
      </Match>
      <Match when={props.denial}>
        {(denial) => (
          <ContentDenied
            denial={denial()}
            onReturnToLibrary={props.onReturnToLibrary}
          />
        )}
      </Match>
      <Match when={props.status === 'ready'}>
        <Switch>
          <Match when={props.place.screen === 'attempt'}>
            <AttemptStage
              attempt={props}
              resultDismissed={resultDismissed()}
              onResultDismissedChange={setResultDismissed}
            />
          </Match>
          <Match when={props.place.screen === 'progress'}>
            <AttemptProgress attempt={props} />
          </Match>
        </Switch>
        {props.confirms}
      </Match>
      <Match when={props.status === 'gone' || props.status === 'missing'}>
        <AttemptUnavailable
          gone={props.status === 'gone'}
          onReturnToLibrary={props.onReturnToLibrary}
        />
      </Match>
    </Switch>
  );
}
