import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import {
  Action,
  changeDestination,
} from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { dailyPuzzleDaysPath } from '@product/game-puzzle-daily-shared/daily-puzzle-link';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { dailyScoreText, dailyStreakText } from './daily-result-text';
import { type CatalogueDaily, useTodaysPuzzle } from './puzzle-daily';
import { usePuzzleGame } from './puzzle-game-context';
import { usePuzzleEntityAndInteractions } from './puzzle-play-queries';
import { useDailyShare } from './use-daily-share';
import { useGameTitle } from './use-game-title';

type DailyActions = {
  pendingPuzzle: string | null;
  onStart: (id: string) => void;
};

type DailyActionProps = DailyActions & {
  daily: CatalogueDaily;
  available: boolean;
  onShare: () => void;
  onDays: () => void;
};

function DailyExtras(
  props: Pick<DailyActionProps, 'daily' | 'onShare' | 'onDays'>
): JSX.Element {
  return (
    <Section purpose="tools">
      <Action
        scope="item"
        purpose="alternative"
        label={t`Share result`}
        disabled={props.daily.standing.score === null}
        run={props.onShare}
        dataSet={{ testid: 'chess-puzzle-daily-share' }}
      />
      <Action
        scope="item"
        purpose="alternative"
        label={t`Earlier days`}
        run={props.onDays}
        dataSet={{ testid: 'chess-puzzle-daily-days' }}
      />
    </Section>
  );
}

/** Today's puzzle, how it went, the run it belongs to and the days before. */
export function DailyAction(props: DailyActionProps): JSX.Element {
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
        dataSet={{ testid: 'chess-puzzle-daily' }}
      />
      <Narrative
        purpose="guidance"
        testId="chess-puzzle-daily-result"
        liveValue
      >
        <Trans>
          Daily puzzle No. {props.daily.standing.number} ·{' '}
          {dailyScoreText(score())}
        </Trans>
      </Narrative>
      <Narrative
        purpose="guidance"
        testId="chess-puzzle-daily-streak"
        liveValue
      >
        {blocked() ? (
          <Trans>Finish your current puzzle first.</Trans>
        ) : !props.available ? (
          <Trans>Waiting for the daily puzzle to sync.</Trans>
        ) : (
          dailyStreakText(props.daily.standing.game)
        )}
      </Narrative>
      <DailyExtras
        daily={props.daily}
        onShare={props.onShare}
        onDays={props.onDays}
      />
    </Section>
  );
}

export function DailyPuzzle(props: DailyActions): JSX.Element {
  const daily = useTodaysPuzzle();
  const { gameId } = usePuzzleGame();
  const title = useGameTitle();
  const router = useRouter();
  const share = useDailyShare();
  const puzzle = usePuzzleEntityAndInteractions(() => daily()?.id ?? '');
  return (
    <Show when={daily()}>
      {(today) => (
        <DailyAction
          daily={today()}
          pendingPuzzle={props.pendingPuzzle}
          onStart={props.onStart}
          onShare={() =>
            share({ id: gameId, title: title(gameId) }, today().standing)
          }
          onDays={() =>
            changeDestination(router, { visit: dailyPuzzleDaysPath(gameId) })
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
