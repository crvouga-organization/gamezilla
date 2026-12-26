import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import {
  Action,
  changeDestination,
} from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { dailyPuzzleArchivePath } from '@product/game-puzzle-daily-shared/daily-puzzle-link';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { dailyScoreText, dailyStreakText } from './daily-result-text';
import { type PuzzleFeedDaily, useTodaysPuzzle } from './puzzle-feed-daily';
import { usePuzzleGame } from './puzzle-feed-game-context';
import { usePuzzleEntityAndInteractions } from './puzzle-feed-play-queries';
import { useDailyShare } from './use-daily-share';
import { useGameTitle } from './use-game-title';

type PuzzleFeedDailyProps = {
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
  const blocked = () =>
    props.pendingPuzzle !== null && props.pendingPuzzle !== props.daily.id;
  const score = () => props.daily.standing.score;
  const label = () => {
    if (props.pendingPuzzle === props.daily.id) return t`Resume daily puzzle`;
    const played = score();
    if (played === null) return t`Play daily puzzle`;
    return played.counts ? t`Replay daily puzzle` : t`Retry daily puzzle`;
  };
  return (
    <Section purpose="actions">
      <Action
        scope="item"
        purpose="alternative"
        label={label()}
        disabled={blocked() || !props.available}
        run={() => props.onStart(props.daily.id)}
        dataSet={{ testid: 'puzzle-feed-daily' }}
      />
      <Narrative purpose="guidance" testId="puzzle-feed-daily-result" liveValue>
        <Trans>
          Daily Puzzle No. {props.daily.standing.number} ·{' '}
          {dailyScoreText(score())}
        </Trans>
      </Narrative>
      <Narrative purpose="guidance" testId="puzzle-feed-daily-streak" liveValue>
        {blocked() ? (
          <Trans>Finish your current puzzle first.</Trans>
        ) : !props.available ? (
          <Trans>Waiting for the daily puzzle to sync.</Trans>
        ) : (
          dailyStreakText(props.daily.standing.game)
        )}
      </Narrative>
      <PuzzleFeedDailyExtras
        daily={props.daily}
        onShare={props.onShare}
        onArchive={props.onArchive}
      />
    </Section>
  );
}

export function PuzzleFeedDailyView(props: PuzzleFeedDailyProps): JSX.Element {
  const daily = useTodaysPuzzle();
  const { gameId } = usePuzzleGame();
  const title = useGameTitle();
  const router = useRouter();
  const share = useDailyShare();
  const puzzle = usePuzzleEntityAndInteractions(() => daily()?.id ?? '');
  return (
    <Show when={daily()}>
      {(today) => (
        <PuzzleFeedDailyAction
          daily={today()}
          pendingPuzzle={props.pendingPuzzle}
          onStart={props.onStart}
          onShare={() =>
            share({ id: gameId, title: title(gameId) }, today().standing)
          }
          onArchive={() =>
            changeDestination(router, { visit: dailyPuzzleArchivePath(gameId) })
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
