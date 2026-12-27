import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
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
import { Preparation } from '@product/game-ui-client/game-menu-screen';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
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

type PuzzleFeedDailyActionProps = PuzzleFeedDailyProps & {
  daily: PuzzleFeedDaily;
  available: boolean;
  onShare: () => void;
  onArchive: () => void;
};

function PuzzleFeedDailyExtras(
  props: Pick<PuzzleFeedDailyActionProps, 'daily' | 'onShare' | 'onArchive'>
): JSX.Element {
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

/** Today's puzzle, how it went, the run it belongs to and the days before. */
export function PuzzleFeedDailyAction(
  props: PuzzleFeedDailyActionProps
): JSX.Element {
  const score = () => props.daily.standing.score;
  const label = () => {
    if (!props.blocked && props.pendingPuzzle === props.daily.id)
      return t`Resume daily puzzle`;
    const played = score();
    if (played === null) return t`Play daily puzzle`;
    return played.counts ? t`Replay daily puzzle` : t`Retry daily puzzle`;
  };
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
            {dailyScoreText(score())}
          </Phrase>
        }
      />
      <Narrative purpose="guidance" testId="puzzle-feed-daily-streak" liveValue>
        {props.blocked ? (
          <Trans>Finish your current puzzle first.</Trans>
        ) : !props.available ? (
          <Trans>Waiting for the daily puzzle to sync.</Trans>
        ) : (
          dailyStreakText(props.daily.standing.game)
        )}
      </Narrative>
      <Action
        scope="step"
        purpose="primary"
        task="play"
        label={label()}
        disabled={props.blocked || !props.available}
        run={() => props.onStart(props.daily.id)}
        dataSet={{ testid: 'puzzle-feed-daily' }}
      />
      <Section purpose="setup">
        <PuzzleFeedDailyExtras
          daily={props.daily}
          onShare={props.onShare}
          onArchive={props.onArchive}
        />
      </Section>
    </Section>
  );
}

function DailyPuzzleDetails(props: PuzzleFeedDailyProps): JSX.Element {
  const { gameId } = usePuzzleGame();
  const title = useGameTitle();
  const router = useRouter();
  const share = useDailyShare();
  const daily = useDailyPuzzle(() =>
    props.blocked ? null : props.pendingPuzzle
  );
  const puzzle = usePuzzleEntityAndInteractions(() => daily()?.id ?? '');
  return (
    <Show
      when={daily()}
      fallback={
        <Narrative purpose="guidance">
          <Trans>Waiting for the daily puzzle to sync.</Trans>
        </Narrative>
      }
    >
      {(today) => (
        <PuzzleFeedDailyAction
          daily={today()}
          blocked={props.blocked}
          pendingPuzzle={props.pendingPuzzle}
          onStart={props.onStart}
          onShare={() =>
            share({ id: gameId, title: title(gameId) }, today().standing)
          }
          onArchive={() =>
            changeDestination(router, {
              visit: dailyPuzzleArchivePath(gameId),
            })
          }
          available={
            puzzle.interactionsReady &&
            !puzzle.isLoading &&
            !!puzzle.fen &&
            !!puzzle.movesStr
          }
        />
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
    <Preparation activity="table" id="puzzle-daily-setup">
      <Collection
        scope="directory"
        title={t`Daily Puzzle`}
        dataSet={{ testid: 'puzzle-daily-setup' }}
      >
        <Show
          when={!props.waiting}
          fallback={
            <Empty
              scope="page"
              subject="time-control"
              title={t`Waiting for the host`}
              body={t`The host hasn't started a puzzle yet.`}
              dataSet={{ testid: 'puzzle-feed-waiting-for-host' }}
            />
          }
        >
          <DailyPuzzleDetails
            blocked={props.blocked}
            pendingPuzzle={props.pendingPuzzle}
            onStart={props.onStart}
          />
        </Show>
      </Collection>
    </Preparation>
  );
}
