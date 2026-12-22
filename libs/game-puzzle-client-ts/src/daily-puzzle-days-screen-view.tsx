import {
  DAILY_PUZZLES_PATH,
  dailyPuzzlePath,
} from '@libs/game-puzzle-shared-ts/puzzle-link';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Page } from '@pkgs/ui-semantic-client-ts/semantic-page';
import { Empty } from '@pkgs/ui-semantic-client-ts/semantic-state';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';

export type DailyDayEntry = {
  readonly number: number;
  readonly date: string;
  readonly result: string;
  readonly state: 'solved' | 'missed' | 'open';
};

export type DailyPuzzleDaysScreenViewProps = {
  /** Null when the game has no daily puzzle. */
  readonly game: { readonly id: string; readonly title: string } | null;
  /** Newest first. */
  readonly days: readonly DailyDayEntry[];
  /** Absent when every day is listed. */
  readonly onMore?: (() => void) | undefined;
  readonly navigate: (href: string) => void;
};

const TOPIC = {
  solved: 'solved',
  missed: 'unsolved',
  open: 'gameHistory',
} as const;

/** `/daily/:gameId`, presentational: every day of one game's daily puzzle. */
export function DailyPuzzleDaysScreenView(
  props: DailyPuzzleDaysScreenViewProps
): JSX.Element {
  return (
    <Page
      purpose="settings"
      route="daily-puzzle-days"
      trail={[
        { name: <Trans>Daily puzzles</Trans>, href: DAILY_PUZZLES_PATH },
        { name: props.game?.title ?? <Trans>Earlier days</Trans> },
      ]}
      dataSet={{ testid: 'daily-puzzle-days-screen' }}
    >
      <Show
        when={props.game}
        fallback={
          <Empty
            scope="page"
            subject="puzzle"
            title={<Trans>This game has no daily puzzle</Trans>}
            body={<Trans>Other games have a new one every day.</Trans>}
            action={{
              label: <Trans>See daily puzzles</Trans>,
              onClick: () => props.navigate(DAILY_PUZZLES_PATH),
            }}
            dataSet={{ testid: 'daily-puzzle-days-unknown' }}
          />
        }
      >
        {(game) => (
          <>
            <Collection
              scope="topic"
              title={<Trans>Days</Trans>}
              note={
                <Trans>
                  Earlier days are for practice. Only today adds to a run.
                </Trans>
              }
            >
              <For each={props.days}>
                {(day) => (
                  <Entry
                    behavior="visit"
                    topic={TOPIC[day.state]}
                    title={
                      <Trans>
                        No. {day.number} · {day.date}
                      </Trans>
                    }
                    description={day.result}
                    href={dailyPuzzlePath(game().id, day.number)}
                    navigate={props.navigate}
                    dataSet={{ testid: `daily-puzzle-day-${day.number}` }}
                  />
                )}
              </For>
            </Collection>
            <Show when={props.onMore} keyed>
              {(more) => (
                <Action
                  scope="item"
                  purpose="alternative"
                  label={<Trans>Show earlier days</Trans>}
                  run={more}
                  dataSet={{ testid: 'daily-puzzle-days-more' }}
                />
              )}
            </Show>
          </>
        )}
      </Show>
    </Page>
  );
}
