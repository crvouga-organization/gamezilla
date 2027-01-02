import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import {
  Action,
  changeDestination,
} from '@platform/ui-semantic-client/semantic-action';
import { Collection } from '@platform/ui-semantic-client/semantic-collection';
import {
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Empty } from '@platform/ui-semantic-client/semantic-state';
import { dailyPuzzleArchivePath } from '@product/game-puzzle-daily-shared/daily-puzzle-link';
import { PuzzleChallengeIntro } from '@product/game-ui-client/game-activity';
import {
  Preparation,
  PreparationStep,
} from '@product/game-ui-client/game-menu-screen';
import { SpaceGameSelect } from '@product/spaces-client/game-setup-mode';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import {
  DailyPuzzleProblem,
  useDailyPuzzleLoading,
} from './daily-puzzle-loading';
import { dailyScoreText, dailyStreakText } from './daily-result-text';
import { type PuzzleFeedDaily, useDailyPuzzle } from './puzzle-feed-daily';
import { usePuzzleGame } from './puzzle-feed-game-context';
import { usePuzzleEntityAndInteractions } from './puzzle-feed-play-queries';
import { useDailyShare } from './use-daily-share';
import { useGameTitle } from './use-game-title';

type PuzzleFeedDailyProps = {
  blocked: boolean;
  pendingPuzzle: string | null;
  onStart: (id: string) => void;
};

type PuzzleFeedDailySetupProps = PuzzleFeedDailyProps & {
  /** Null until the day's puzzle has synced. */
  daily: PuzzleFeedDaily | null;
  available: boolean;
  onShare: () => void;
  onArchive: () => void;
};

function DailyFrame(props: {
  next: JSX.Element;
  children: JSX.Element;
}): JSX.Element {
  return (
    <Preparation activity="table" id="puzzle-daily-setup" next={props.next}>
      <Collection
        scope="directory"
        title={t`Daily Puzzle`}
        dataSet={{ testid: 'puzzle-daily-setup' }}
      >
        <SpaceGameSelect />
        {props.children}
      </Collection>
    </Preparation>
  );
}

function PuzzleFeedDailyExtras(props: {
  daily: PuzzleFeedDaily;
  onShare: () => void;
  onArchive: () => void;
}): JSX.Element {
  return (
    <Section purpose="tools">
      <Action
        scope="item"
        purpose="alternative"
        label={t`Share result`}
        disabled={props.daily.standing.score === null}
        run={props.onShare}
        dataSet={{ testid: 'puzzle-feed-daily-share' }}
      />
      <Action
        scope="item"
        purpose="alternative"
        label={t`Daily Puzzle Archive`}
        run={props.onArchive}
        dataSet={{ testid: 'puzzle-feed-daily-archive' }}
      />
    </Section>
  );
}

function PlayDaily(
  props: PuzzleFeedDailyProps & { daily: PuzzleFeedDaily; available: boolean }
): JSX.Element {
  const label = () => {
    if (!props.blocked && props.pendingPuzzle === props.daily.id)
      return t`Resume daily puzzle`;
    const played = props.daily.standing.score;
    if (played === null) return t`Play daily puzzle`;
    return played.counts ? t`Replay daily puzzle` : t`Retry daily puzzle`;
  };
  return (
    <PreparationStep task="practice">
      <Action
        scope="step"
        purpose="primary"
        task="play"
        label={label()}
        disabled={props.blocked || !props.available}
        run={() => props.onStart(props.daily.id)}
        dataSet={{ testid: 'puzzle-feed-daily' }}
      />
    </PreparationStep>
  );
}

function DailyStandingLines(props: {
  setup: PuzzleFeedDailySetupProps;
  daily: PuzzleFeedDaily;
}): JSX.Element {
  return (
    <Section purpose="directory">
      <PuzzleChallengeIntro
        mode="daily"
        goal={<Trans>Daily Puzzle No. {props.daily.standing.number}</Trans>}
        guidance={
          <Phrase
            purpose="metadata"
            update="event"
            testId="puzzle-feed-daily-result"
          >
            {dailyScoreText(props.daily.standing.score)}
          </Phrase>
        }
      />
      <Narrative purpose="guidance" testId="puzzle-feed-daily-streak" liveValue>
        {props.setup.blocked ? (
          <Trans>Finish your current puzzle first.</Trans>
        ) : !props.setup.available ? (
          <Trans>Waiting for the daily puzzle to sync.</Trans>
        ) : (
          dailyStreakText(props.daily.standing.game)
        )}
      </Narrative>
      <Section purpose="setup">
        <PuzzleFeedDailyExtras
          daily={props.daily}
          onShare={props.setup.onShare}
          onArchive={props.setup.onArchive}
        />
      </Section>
    </Section>
  );
}

/** Today's puzzle, how it went, the run it belongs to and the days before, over the command that plays it. */
export function PuzzleFeedDailySetup(
  props: PuzzleFeedDailySetupProps
): JSX.Element {
  return (
    <DailyFrame
      next={
        <Show when={props.daily}>
          {(daily) => (
            <PlayDaily
              daily={daily()}
              blocked={props.blocked}
              pendingPuzzle={props.pendingPuzzle}
              available={props.available}
              onStart={props.onStart}
            />
          )}
        </Show>
      }
    >
      <Show
        when={props.daily}
        fallback={
          <Narrative purpose="guidance">
            <Trans>Waiting for the daily puzzle to sync.</Trans>
          </Narrative>
        }
      >
        {(daily) => <DailyStandingLines setup={props} daily={daily()} />}
      </Show>
    </DailyFrame>
  );
}

function TodaysPuzzle(props: PuzzleFeedDailyProps): JSX.Element {
  const { gameId } = usePuzzleGame();
  const title = useGameTitle();
  const router = useRouter();
  const share = useDailyShare();
  const daily = useDailyPuzzle(() =>
    props.blocked ? null : props.pendingPuzzle
  );
  const puzzle = usePuzzleEntityAndInteractions(() => daily()?.id ?? '');
  const available = () =>
    puzzle.interactionsReady &&
    !puzzle.isLoading &&
    !!puzzle.fen &&
    !!puzzle.movesStr;
  const loading = useDailyPuzzleLoading(
    useSyncEngine(),
    () => (props.blocked || available() ? null : (daily()?.id ?? 'today')),
    () => !available()
  );
  const archive = () =>
    changeDestination(router, {
      visit: dailyPuzzleArchivePath(gameId),
    });
  return (
    <Show
      when={loading.issue()}
      keyed
      fallback={
        <PuzzleFeedDailySetup
          daily={daily()}
          blocked={props.blocked}
          pendingPuzzle={props.pendingPuzzle}
          onStart={props.onStart}
          onShare={() => {
            const today = daily();
            if (today)
              share({ id: gameId, title: title(gameId) }, today.standing);
          }}
          onArchive={archive}
          available={available()}
        />
      }
    >
      {(issue) => (
        <DailyFrame next={null}>
          <DailyPuzzleProblem
            issue={issue}
            onRetry={loading.retry}
            onArchive={archive}
          />
        </DailyFrame>
      )}
    </Show>
  );
}

export function PuzzleFeedDailyView(
  props: PuzzleFeedDailyProps & {
    waiting: boolean;
  }
): JSX.Element {
  return (
    <Show
      when={!props.waiting}
      fallback={
        <DailyFrame next={null}>
          <Empty
            scope="page"
            subject="time-control"
            title={t`Waiting for the host`}
            body={t`The host hasn't started a puzzle yet.`}
            dataSet={{ testid: 'puzzle-feed-waiting-for-host' }}
          />
        </DailyFrame>
      }
    >
      <TodaysPuzzle
        blocked={props.blocked}
        pendingPuzzle={props.pendingPuzzle}
        onStart={props.onStart}
      />
    </Show>
  );
}
