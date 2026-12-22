import type { DailyStreak } from '@libs/game-puzzle-shared-ts/daily-results';
import {
  DAILY_PUZZLES_PATH,
  dailyPuzzleDaysPath,
  dailyPuzzlePath,
} from '@libs/game-puzzle-shared-ts/puzzle-link';
import { t } from '@lingui/core/macro';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Summary } from '@pkgs/ui-records-client-ts/summary';
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Page } from '@pkgs/ui-semantic-client-ts/semantic-page';
import type { JSX } from '@solidjs/web';
import { For } from 'solid-js';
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
      <Summary
        label={t`Days in a row with a daily puzzle`}
        testId="daily-puzzles-streak"
        {...(props.ready
          ? {
              state: 'ready' as const,
              figures: [
                {
                  label: <Trans>Days in a row</Trans>,
                  value: props.streak.current,
                },
                { label: <Trans>Best run</Trans>, value: props.streak.best },
              ],
            }
          : {
              state: 'pending' as const,
              figures: [
                { label: <Trans>Days in a row</Trans> },
                { label: <Trans>Best run</Trans> },
              ],
            })}
      />
      <Collection
        scope="topic"
        title={<Trans>Today</Trans>}
        note={
          <Trans>
            Everyone gets the same puzzle. The next ones arrive at 00:00 UTC.
          </Trans>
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
      <Collection
        scope="topic"
        title={<Trans>Earlier days</Trans>}
        note={<Trans>Play any day you like. Only today adds to a run.</Trans>}
      >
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
