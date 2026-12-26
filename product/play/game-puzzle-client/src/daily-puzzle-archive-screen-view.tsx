import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import {
  Details,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import { Page } from '@platform/ui-semantic-client/semantic-page';
import { Empty } from '@platform/ui-semantic-client/semantic-state';
import {
  DAILY_PUZZLES_PATH,
  dailyPuzzlePath,
} from '@product/game-puzzle-daily-shared/daily-puzzle-link';
import { usePuzzleModeLabel } from '@product/spaces-client/mode-screens';
import { RecordList } from '@product/ui-records-client/listing';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

export type DailyDayEntry = {
  readonly number: number;
  readonly date: string;
  readonly result: string;
  readonly state: 'solved' | 'missed' | 'open';
};

export type DailyPuzzleArchiveScreenViewProps = {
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

function DayRows(
  props: Omit<DailyPuzzleArchiveScreenViewProps, 'game'> & {
    readonly gameId: string;
  }
): JSX.Element {
  return (
    <>
      <Collection
        scope="directory"
        title={<Trans>Daily Puzzle Archive</Trans>}
        help={
          <Details
            purpose="help"
            title={t`Daily puzzle runs`}
            toggleTestId="daily-puzzle-archive-help"
          >
            <Narrative purpose="body">
              <Trans>
                Earlier days are for practice. Only today adds to a run.
              </Trans>
            </Narrative>
          </Details>
        }
      >
        <RecordList items={props.days} identify={(day) => String(day.number)}>
          {(day) => (
            <Entry
              behavior="visit"
              topic={TOPIC[day().state]}
              title={
                <Trans>
                  No. {day().number} · {day().date}
                </Trans>
              }
              description={day().result}
              href={dailyPuzzlePath(props.gameId, day().number)}
              navigate={props.navigate}
              dataSet={{ testid: `daily-puzzle-day-${day().number}` }}
            />
          )}
        </RecordList>
      </Collection>
      <Show when={props.onMore} keyed>
        {(more) => (
          <Action
            scope="item"
            purpose="alternative"
            label={<Trans>Show earlier days</Trans>}
            run={more}
            dataSet={{ testid: 'daily-puzzle-archive-more' }}
          />
        )}
      </Show>
    </>
  );
}

/** `/daily/:gameId`, presentational: every day of one game's daily puzzle. */
export function DailyPuzzleArchiveScreenView(
  props: DailyPuzzleArchiveScreenViewProps
): JSX.Element {
  const modeLabel = usePuzzleModeLabel();
  return (
    <Page
      purpose="settings"
      route="daily-puzzle-days"
      trail={[
        { name: modeLabel('daily-puzzles'), href: DAILY_PUZZLES_PATH },
        { name: props.game?.title ?? <Trans>Daily Puzzle Archive</Trans> },
      ]}
      dataSet={{ testid: 'daily-puzzle-archive-screen' }}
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
            dataSet={{ testid: 'daily-puzzle-archive-unknown' }}
          />
        }
      >
        {(game) => (
          <DayRows
            gameId={game().id}
            days={props.days}
            onMore={props.onMore}
            navigate={props.navigate}
          />
        )}
      </Show>
    </Page>
  );
}
