import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  dailyDayOf,
  UTC_DAY_MS,
} from '@platform/turn-game-shared/daily-puzzles';
import {
  Collection,
  CollectionContext,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import {
  Details,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import { Page } from '@platform/ui-semantic-client/semantic-page';
import { Section, Topics } from '@platform/ui-semantic-client/semantic-section';
import {
  DAILY_PUZZLES_PATH,
  dailyPuzzleArchivePath,
  dailyPuzzlePath,
} from '@product/game-puzzle-daily-shared/daily-puzzle-link';
import type { DailyStreak } from '@product/game-puzzle-daily-shared/daily-results';
import { usePuzzleModeLabel } from '@product/spaces-client/mode-screens';
import { Summary } from '@product/ui-records-client/summary';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import { useDailyPeriod } from './daily-archive-visit';
import { dailyStreakText, dayRun } from './daily-result-text';

export type DailyPuzzleGameToday = {
  readonly id: string;
  readonly title: string;
  readonly number: number;
  readonly status: string;
  readonly solved: boolean;
  readonly run: number | null;
};

export type DailyPuzzlesScreenViewProps = {
  readonly games: readonly DailyPuzzleGameToday[];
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
  const { i18n, t } = useLingui();
  const puzzleDate = () => {
    const sharedNumber = props.games[0]?.number;
    if (sharedNumber === undefined) return t`Today`;
    return i18n().date(new Date(dailyDayOf(sharedNumber) * UTC_DAY_MS), {
      dateStyle: 'medium',
      timeZone: 'UTC',
    });
  };
  return (
    <Collection
      scope="topic"
      title={puzzleDate()}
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
            value={game.run === null ? undefined : dayRun(game.run)}
            href={dailyPuzzlePath(game.id, game.number)}
            navigate={props.navigate}
            dataSet={{ testid: `daily-puzzle-today-${game.id}` }}
          />
        )}
      </For>
    </Collection>
  );
}

function DailyPuzzleArchiveRows(props: GameRows): JSX.Element {
  return (
    <Collection scope="topic" title={<Trans>Daily Puzzle Archive</Trans>}>
      <For each={props.games}>
        {(game) => (
          <Entry
            behavior="visit"
            topic="gameHistory"
            title={game.title}
            href={dailyPuzzleArchivePath(game.id)}
            navigate={props.navigate}
            dataSet={{ testid: `daily-puzzle-archive-${game.id}` }}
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
  const modeLabel = usePuzzleModeLabel();
  const { t } = useLingui();
  const [period, setPeriod] = useDailyPeriod();
  return (
    <Page
      purpose="settings"
      route="daily-puzzles"
      trail={[
        { name: <Trans>Spaces</Trans>, href: '/' },
        { name: modeLabel('daily-puzzles') },
      ]}
      dataSet={{ testid: 'daily-puzzles-screen' }}
    >
      <Topics
        purpose="sections"
        label={modeLabel('daily-puzzles')}
        testId="daily-puzzles"
        topics={[
          { value: 'today', label: t`Today` },
          { value: 'archive', label: t`Archive` },
        ]}
        current={period()}
        choose={setPeriod}
      >
        {(tab) =>
          tab === 'today' ? (
            <Section purpose="collection">
              <TodayRows games={props.games} navigate={props.navigate} />
              <CollectionContext>
                <RunFigures streak={props.streak} ready={props.ready} />
              </CollectionContext>
            </Section>
          ) : (
            <DailyPuzzleArchiveRows
              games={props.games}
              navigate={props.navigate}
            />
          )
        }
      </Topics>
    </Page>
  );
}

/** One row for a list of places: the daily puzzles, and the run at stake. */
export function DailyPuzzlesEntryView(props: {
  readonly streak: DailyStreak;
  readonly navigate: (href: string) => void;
}): JSX.Element {
  const modeLabel = usePuzzleModeLabel();
  return (
    <Entry
      behavior="visit"
      topic={props.streak.today ? 'solved' : 'gameChoices'}
      title={modeLabel('daily-puzzles')}
      description={dailyStreakText(props.streak)}
      valueKind="progress"
      href={DAILY_PUZZLES_PATH}
      navigate={props.navigate}
      dataSet={{ testid: 'daily-puzzles-entry' }}
    />
  );
}
