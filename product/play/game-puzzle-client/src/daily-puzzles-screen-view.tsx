import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import {
  Details,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import { Page } from '@platform/ui-semantic-client/semantic-page';
import {
  DAILY_PUZZLES_PATH,
  dailyPuzzleDaysPath,
  dailyPuzzlePath,
} from '@product/game-puzzle-daily-shared/daily-puzzle-link';
import type { DailyStreak } from '@product/game-puzzle-daily-shared/daily-results';
import { Summary } from '@product/ui-records-client/summary';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import { dailyStreakText } from './daily-result-text';

export type DailyGameToday = {
  readonly id: string;
  readonly title: string;
  readonly number: number;
  readonly status: string;
  readonly solved: boolean;
  readonly run: string | null;
};

export type DailyPuzzlesScreenViewProps = {
  readonly games: readonly DailyGameToday[];
  readonly streak: DailyStreak;
  /** False while the results kept on this device are being read. */
  readonly ready: boolean;
  readonly navigate: (href: string) => void;
};

function RunFigures(
  props: Pick<DailyPuzzlesScreenViewProps, 'streak' | 'ready'>
): JSX.Element {
  const { t } = useLingui();
  return (
    <Show
      when={props.ready}
      fallback={
        <Summary
          state="pending"
          label={t`Days in a row with a daily puzzle`}
          testId="daily-puzzles-streak"
          figures={[
            { label: <Trans>Days in a row</Trans> },
            { label: <Trans>Best run</Trans> },
          ]}
        />
      }
    >
      <Summary
        state="ready"
        label={t`Days in a row with a daily puzzle`}
        testId="daily-puzzles-streak"
        figures={[
          { label: <Trans>Days in a row</Trans>, value: props.streak.current },
          { label: <Trans>Best run</Trans>, value: props.streak.best },
        ]}
      />
    </Show>
  );
}

type GameRows = Pick<DailyPuzzlesScreenViewProps, 'games' | 'navigate'>;

function TodayRows(props: GameRows): JSX.Element {
  const { t } = useLingui();
  return (
    <Collection
      scope="topic"
      title={<Trans>Today</Trans>}
      help={
        <Details
          purpose="help"
          title={t`How daily puzzles work`}
          toggleTestId="daily-puzzles-help"
        >
          <Narrative purpose="body">
            <Trans>
              Everyone gets the same puzzle. The next ones arrive at 00:00 UTC.
            </Trans>
          </Narrative>
          <Narrative purpose="body">
            <Trans>Play any day you like. Only today adds to a run.</Trans>
          </Narrative>
        </Details>
      }
    >
      <For each={props.games}>
        {(game) => (
          <Entry
            behavior="visit"
            topic={game.solved ? 'solved' : 'gameChoices'}
            title={game.title}
            description={
              <>
                <Trans>No. {game.number}</Trans> · {game.status}
              </>
            }
            valueKind="progress"
            value={game.run ?? undefined}
            href={dailyPuzzlePath(game.id, game.number)}
            navigate={props.navigate}
            dataSet={{ testid: `daily-puzzle-today-${game.id}` }}
          />
        )}
      </For>
    </Collection>
  );
}

function EarlierDayRows(props: GameRows): JSX.Element {
  return (
    <Collection scope="topic" title={<Trans>Earlier days</Trans>}>
      <For each={props.games}>
        {(game) => (
          <Entry
            behavior="visit"
            topic="gameHistory"
            title={game.title}
            href={dailyPuzzleDaysPath(game.id)}
            navigate={props.navigate}
            dataSet={{ testid: `daily-puzzle-days-${game.id}` }}
          />
        )}
      </For>
    </Collection>
  );
}

/**
 * `/daily`, presentational: today's puzzle in every game, how each went, the
 * days in a row, and the way to earlier days.
 */
export function DailyPuzzlesScreenView(
  props: DailyPuzzlesScreenViewProps
): JSX.Element {
  return (
    <Page
      purpose="settings"
      route="daily-puzzles"
      trail={[{ name: <Trans>Daily puzzles</Trans> }]}
      dataSet={{ testid: 'daily-puzzles-screen' }}
    >
      <RunFigures streak={props.streak} ready={props.ready} />
      <TodayRows games={props.games} navigate={props.navigate} />
      <EarlierDayRows games={props.games} navigate={props.navigate} />
    </Page>
  );
}

/** One row for a list of places: the daily puzzles, and the run at stake. */
export function DailyPuzzlesEntryView(props: {
  readonly streak: DailyStreak;
  readonly navigate: (href: string) => void;
}): JSX.Element {
  return (
    <Entry
      behavior="visit"
      topic={props.streak.today ? 'solved' : 'gameChoices'}
      title={<Trans>Daily puzzles</Trans>}
      description={dailyStreakText(props.streak)}
      valueKind="progress"
      href={DAILY_PUZZLES_PATH}
      navigate={props.navigate}
      dataSet={{ testid: 'daily-puzzles-entry' }}
    />
  );
}
