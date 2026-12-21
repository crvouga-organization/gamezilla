import { solveStars } from '@libs/game-puzzle-shared-ts/puzzle-stars';
import type { ContentAttemptPlace } from '@libs/puzzle-draft-client-ts/content-places';
import type { PuzzleContentFrame } from '@libs/puzzle-draft-client-ts/puzzle-content-client';
import { PuzzleScore } from '@pkgs/game-board-ui-client-ts/composition';
import {
  type CompanionPrompt,
  Guidance,
} from '@pkgs/game-companion-client-ts/guidance';
import { PuzzleFinish } from '@pkgs/game-companion-client-ts/puzzle-tasks';
import {
  Audience,
  GameActivity,
  Playfield,
  PlaySession,
  useResultReveal,
} from '@pkgs/game-ui-client-ts/game-activity';
import { Achievement } from '@pkgs/game-ui-client-ts/game-result/completion';
import { GameWatchingFooter } from '@pkgs/game-ui-client-ts/game-watching';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import type { PuzzleMoveTarget } from '@pkgs/turn-game-shared-ts/puzzle-content';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Phrase } from '@pkgs/ui-semantic-client-ts/semantic-content';
import {
  Activity,
  useSpaceSessionStatus,
} from '@pkgs/ui-semantic-client-ts/semantic-session';
import type { DenialView } from '@pkgs/ui-semantic-client-ts/semantic-state';
import {
  Alert,
  Alerts,
  Failure,
  Loading,
  Restriction,
} from '@pkgs/ui-semantic-client-ts/semantic-state';
import { Status } from '@pkgs/ui-semantic-client-ts/semantic-status';

import type { JSX } from '@solidjs/web';
import { createEffect, createSignal, Match, Show, Switch } from 'solid-js';
import type { useAttemptBookmarks } from './attempt-bookmarks';
import {
  ContentAttemptProgressView,
  ContentAttemptSaveStatus,
  useSolvedMessage,
} from './content-attempt-progress-view';

export type ContentAttemptStatus = 'loading' | 'gone' | 'missing' | 'ready';

export type ContentAttemptSummary = {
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
};

export type AttemptFigure = {
  readonly key: string;
  readonly label: string;
  readonly value: string;
};

export type PuzzlePackStageScreenViewProps = {
  readonly status: ContentAttemptStatus;
  readonly prompt?: CompanionPrompt | undefined;
  /** Set when the person may not change this attempt. */
  readonly denial?: DenialView | undefined;
  /** The small screen shown: the board, or where the attempt stands. */
  readonly place: ContentAttemptPlace;
  readonly onOpen: (place: ContentAttemptPlace) => void;
  readonly attempt: ContentAttemptSummary;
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
   * The game's own figures for where the attempt stands, by its labels
   * (`Connected pairs 2`, `Moves 12`); empty when it gives none.
   */
  readonly figures?: readonly AttemptFigure[] | undefined;
  readonly figuresPlacement?: PuzzleContentFrame['figuresPlacement'];
  /** The attempt's confirmation dialogs, kept whichever place is shown. */
  readonly confirms?: JSX.Element;
  /** True when a space guest is spectating the host's live attempt. */
  readonly spectating?: boolean | undefined;
  readonly onRetryChange: () => void;
  readonly onNextPack?: (() => void) | undefined;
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

function figuresText(props: PuzzlePackStageScreenViewProps): string {
  return (props.figures ?? [])
    .map((figure) => `${figure.label} ${figure.value}`)
    .join(' · ');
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

function SolvedCard(props: {
  readonly prompt: CompanionPrompt | undefined;
  readonly attempt: Pick<
    PuzzlePackStageScreenViewProps,
    'packComplete' | 'pack' | 'playtest' | 'hintsUsed' | 'moveTarget'
  >;
}): JSX.Element {
  const { t } = useLingui();
  const title = () =>
    props.attempt.packComplete === true ? t`Pack complete!` : t`Puzzle solved!`;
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
          <Guidance
            purpose="completion"
            prompt={props.prompt}
            message={message()}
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
  readonly attempt: Pick<PuzzlePackStageScreenViewProps, 'unreadable'>;
}): JSX.Element {
  return (
    <Alert severity="error">
      <Show
        when={props.attempt.unreadable === true}
        fallback={
          <Trans>
            This saved position cannot be opened. Choose another kept
            continuation under Progress, or restart. Your earlier attempt stays
            saved.
          </Trans>
        }
      >
        <Trans>
          This puzzle cannot be opened. Your attempt stays saved. Return to the
          library to choose another puzzle.
        </Trans>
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
  const device = useSpaceSessionStatus();
  return (
    <Show when={!device?.readOnly && !props.attempt.spectating}>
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
  readonly spectating?: boolean | undefined;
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
        return t`Word accepted. Look for a letter that can join another word.`;
      default:
        return (
          props.description.trim() ||
          (props.spectating
            ? t`Watching the host solve this puzzle.`
            : t`Try a move. You can undo it or restart at any time.`)
        );
    }
  };
}

function AttemptCompanion(props: AttemptCompanionProps): JSX.Element {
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
  const result = () =>
    showingResult() && prompt()?.query.concept === 'puzzleSolved'
      ? prompt()
      : undefined;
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
        />
      }
      history={<Show when={!readOnly()}>{props.attempt.support}</Show>}
      packComplete={props.attempt.packComplete === true}
      notices={<ChangeNotSaved attempt={props.attempt} />}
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
          <GameWatchingFooter
            title={<Trans>You're watching</Trans>}
            detail={<Trans>The host leads this puzzle.</Trans>}
            dataSet={{ testid: 'content-attempt-watching' }}
          />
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
      description={t`Where this attempt stands`}
      dataSet={attemptDataSet(props.attempt)}
    >
      <AttemptAlerts attempt={props.attempt} />
      <ContentAttemptProgressView view={props.attempt} />
    </Activity>
  );
}

function AttemptUnavailable(props: {
  gone: boolean;
  onReturnToLibrary: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Failure
      scope="page"
      title={
        props.gone
          ? t`This attempt is no longer here`
          : t`This puzzle has not reached this device`
      }
      body={
        props.gone
          ? t`It was removed, or it belongs to another account. Return to puzzles to continue another.`
          : t`Return to puzzles, reconnect and open the attempt again. Your progress stays saved.`
      }
      secondary={{
        label: t`Return to puzzles`,
        onClick: () => props.onReturnToLibrary(),
      }}
    />
  );
}

function useSolvedDialogMemory(props: PuzzlePackStageScreenViewProps) {
  const [dismissed, setDismissed] = createSignal(false);
  createEffect(
    () => props.attempt.id,
    (_id, previousId) => {
      if (previousId !== undefined) setDismissed(false);
    }
  );
  createEffect(
    () => props.complete,
    (complete) => {
      if (!complete) setDismissed(false);
    }
  );
  createEffect(
    () => props.place.screen === 'progress' && props.complete,
    (viewedProgress) => {
      if (viewedProgress) setDismissed(true);
    }
  );
  return [dismissed, setDismissed] as const;
}

function AttemptDenied(props: {
  denial: DenialView;
  onReturnToLibrary: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Restriction
      denial={{
        ...props.denial,
        action: props.denial.action ?? {
          label: t`Return to puzzles`,
          onPress: () => props.onReturnToLibrary(),
        },
      }}
    />
  );
}

/**
 * A saved attempt at a published puzzle or a private playtest,
 * presentational, as two small screens. `attempt` is the stage: the
 * puzzle's title and difficulty, what it asks, the game's player on the
 * saved position, the save status as its one status line, undo, redo and
 * restart, and one control onward. `progress` is where the attempt stands:
 * its place in its pack and the next puzzle, the game's figures, the save
 * status, the completion, and the kept positions. A change that was not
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
          <AttemptDenied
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
