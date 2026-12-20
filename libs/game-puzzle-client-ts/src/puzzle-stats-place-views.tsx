import type { PuzzleGameLogEntry } from '@libs/game-puzzle-shared-ts/stats';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import {
  Narrative,
  Phrase,
} from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Activity } from '@pkgs/ui-semantic-client-ts/semantic-session';
import {
  Empty,
  Loading,
  Subject,
} from '@pkgs/ui-semantic-client-ts/semantic-state';

import type { JSX } from '@solidjs/web';
import { createMemo, Match, Show, Switch } from 'solid-js';
import { PuzzleGameLog } from './puzzle-game-log';
import { PuzzleRatingCard } from './puzzle-rating-card';
import { PuzzleRatingHistory } from './puzzle-rating-history';
import { PuzzleStatsCards } from './puzzle-stats-cards';
import type { PuzzleStatsScreenViewProps } from './puzzle-stats-screen-view';

function titleOf(
  props: PuzzleStatsScreenViewProps,
  title: () => JSX.Element
): JSX.Element | undefined {
  return props.titled === false ? undefined : title();
}

function LatestPuzzle(props: { entry: PuzzleGameLogEntry }): JSX.Element {
  return (
    <Phrase
      purpose="citation"
      testId="chess-stats-latest"
      dataSet={{ puzzle: props.entry.puzzleId }}
    >
      <Switch fallback={<Trans>Abandoned</Trans>}>
        <Match when={props.entry.outcome === 'solved'}>
          <Trans>Solved</Trans>
        </Match>
        <Match when={props.entry.outcome === 'failed'}>
          <Trans>Failed</Trans>
        </Match>
      </Switch>{' '}
      {props.entry.puzzleRating}
    </Phrase>
  );
}

function filteredPuzzles(
  log: readonly PuzzleGameLogEntry[],
  stats: Pick<PuzzleStatsScreenViewProps, 'practiced' | 'queue' | 'saved'>,
  list: 'saved' | 'revisit'
): PuzzleGameLogEntry[] {
  if (list === 'saved') {
    const saved = new Map(stats.saved);
    for (const entry of log) {
      const snapshot = saved.get(entry.puzzleId);
      if (snapshot && entry.at > snapshot.at) saved.set(entry.puzzleId, entry);
    }
    return [...saved.values()].sort(
      (a, b) => Date.parse(b.at) - Date.parse(a.at)
    );
  }
  const due = stats.queue?.due ?? [];
  const seen = new Set(due.map((entry) => entry.puzzleId));
  const missed = log.filter((entry) => {
    if (seen.has(entry.puzzleId)) return false;
    seen.add(entry.puzzleId);
    return (
      entry.outcome !== 'solved' &&
      stats.practiced?.get(entry.puzzleId) !== entry.at
    );
  });
  return [...due, ...missed];
}

function NextPractice(props: { next: number }): JSX.Element {
  const { i18n } = useLingui();
  const date = () =>
    i18n().date(new Date(props.next), {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  return <Trans>Next practice on this device is {date()}.</Trans>;
}

type StatsRowsProps = {
  readonly stats: Pick<
    PuzzleStatsScreenViewProps,
    'gameLog' | 'practiced' | 'queue' | 'saved' | 'onOpen'
  >;
};

function TrainingRows(props: StatsRowsProps): JSX.Element {
  return (
    <>
      <Entry
        behavior="open"
        identity={<Subject subject="puzzle" />}
        title={<Trans>Puzzles to revisit</Trans>}
        description={
          <Show
            when={props.stats.practiced !== undefined}
            fallback={<Trans>Your last attempt failed or was abandoned.</Trans>}
          >
            <Show
              when={props.stats.queue?.next}
              keyed
              fallback={
                <Trans>
                  Clean solves schedule retries after 1, 3 and 7 days on this
                  device.
                </Trans>
              }
            >
              {(next) => <NextPractice next={next} />}
            </Show>
          </Show>
        }
        value={
          <Phrase purpose="citation">
            <Trans>
              {
                filteredPuzzles(props.stats.gameLog, props.stats, 'revisit')
                  .length
              }{' '}
              due
            </Trans>
          </Phrase>
        }
        run={() => props.stats.onOpen({ screen: 'revisit' })}
        dataSet={{ testid: 'puzzle-stats-open-revisit' }}
      />
      <Entry
        behavior="open"
        identity={<Subject subject="puzzle" />}
        title={<Trans>Saved puzzles</Trans>}
        description={
          <Trans>
            Bookmarks on this device stay saved after you solve them.
          </Trans>
        }
        value={
          <Phrase purpose="citation">{props.stats.saved?.size ?? 0}</Phrase>
        }
        run={() => props.stats.onOpen({ screen: 'saved' })}
        dataSet={{ testid: 'puzzle-stats-open-saved' }}
      />
    </>
  );
}

function StatsRows(props: StatsRowsProps): JSX.Element {
  const rated = (): number =>
    props.stats.gameLog.filter((entry) => entry.rated).length;
  return (
    <Collection scope="topic">
      <Entry
        behavior="open"
        identity={<Subject subject="stats" />}
        title={<Trans>Rating trend</Trans>}
        value={
          <Phrase purpose="citation" testId="chess-stats-rated-count">
            <Trans>{rated()} rated</Trans>
          </Phrase>
        }
        run={() => props.stats.onOpen({ screen: 'trend' })}
        dataSet={{ testid: 'chess-stats-open-trend' }}
      />
      <Entry
        behavior="open"
        identity={<Subject subject="history" />}
        title={<Trans>Game log</Trans>}
        value={
          <Show
            when={props.stats.gameLog[0]}
            keyed
            fallback={
              <Phrase purpose="citation" testId="chess-stats-log-empty">
                <Trans>None yet</Trans>
              </Phrase>
            }
          >
            {(latest) => <LatestPuzzle entry={latest} />}
          </Show>
        }
        run={() => props.stats.onOpen({ screen: 'log' })}
        dataSet={{ testid: 'chess-stats-open-log' }}
      />
      <TrainingRows stats={props.stats} />
    </Collection>
  );
}

/**
 * The `summary` place: the rating, played, solved and accuracy at one
 * glance, and the rows on to the trend and the log.
 */
export function PuzzleStatsSummaryView(
  props: PuzzleStatsScreenViewProps
): JSX.Element {
  return (
    <Activity
      purpose="report"
      route="puzzle-stats"
      title={titleOf(props, () => <Trans>Puzzle stats</Trans>)}
      inDocument={props.nested}
    >
      <Show when={props.stage === 'ready'} fallback={<Loading scope="page" />}>
        <Section purpose="directory">
          <PuzzleRatingCard
            stats={props.stats}
            ratingTestId="chess-stats-elo"
          />
          <Show when={props.stats.totalPlayed === 0}>
            <Narrative purpose="guidance" testId="chess-stats-first-run">
              <Trans>
                Solve your first rated puzzle and your rating, accuracy and
                streak start counting here.
              </Trans>
            </Narrative>
          </Show>
          <PuzzleStatsCards stats={props.stats} />
          <StatsRows stats={props} />
        </Section>
      </Show>
    </Activity>
  );
}

/**
 * The `trend` place: the rating over time, drawn and in numbers (the rating
 * after each of the latest rated puzzles), or that nothing is rated yet.
 */
export function PuzzleStatsTrendView(
  props: PuzzleStatsScreenViewProps
): JSX.Element {
  const rated = (): boolean => props.gameLog.some((entry) => entry.rated);
  return (
    <Activity
      purpose="report"
      route="puzzle-stats-trend"
      title={titleOf(props, () => <Trans>Rating trend</Trans>)}
      dataSet={{ testid: 'chess-stats-trend' }}
      inDocument={props.nested}
    >
      <Show
        when={rated()}
        fallback={
          <Empty
            scope="section"
            subject="stats"
            title={<Trans>No rated puzzles yet.</Trans>}
            body={<Trans>Solve a puzzle and your rating starts moving.</Trans>}
            dataSet={{ testid: 'chess-stats-trend-empty' }}
          />
        }
      >
        <Section purpose="directory">
          <PuzzleRatingCard
            stats={props.stats}
            chartTestId="chess-stats-sparkline"
          />
          <PuzzleRatingHistory entries={props.gameLog} />
        </Section>
      </Show>
    </Activity>
  );
}

function EmptyTrainingList(props: {
  saved: boolean;
  queue: PuzzleStatsScreenViewProps['queue'];
}): JSX.Element {
  return (
    <Empty
      scope="section"
      subject="puzzle"
      title={
        props.saved ? (
          <Trans>No saved puzzles</Trans>
        ) : (
          <Trans>No puzzles to revisit</Trans>
        )
      }
      body={
        props.saved ? (
          <Trans>
            Open a puzzle from your game log and choose Save puzzle.
          </Trans>
        ) : (
          <Show
            when={props.queue?.next}
            keyed
            fallback={
              <Trans>
                Failed and abandoned attempts appear here until you solve the
                puzzle.
              </Trans>
            }
          >
            {(next) => <NextPractice next={next} />}
          </Show>
        )
      }
    />
  );
}

/**
 * All lists open the same puzzle review and practice controls.
 */
export function PuzzleStatsLogView(
  props: PuzzleStatsScreenViewProps
): JSX.Element {
  const revisit = () => props.place.screen === 'revisit';
  const saved = () => props.place.screen === 'saved';
  const entries = createMemo(() => {
    const list = props.place.screen;
    return list === 'saved' || list === 'revisit'
      ? filteredPuzzles(props.gameLog, props, list)
      : props.gameLog;
  });
  return (
    <Activity
      purpose="report"
      route="puzzle-stats-log"
      title={titleOf(props, () =>
        saved() ? (
          <Trans>Saved puzzles</Trans>
        ) : revisit() ? (
          <Trans>Puzzles to revisit</Trans>
        ) : (
          <Trans>Game log</Trans>
        )
      )}
      dataSet={{ testid: 'chess-stats-log' }}
      inDocument={props.nested}
    >
      <Show
        when={props.place.screen === 'log' || entries().length > 0}
        fallback={<EmptyTrainingList saved={saved()} queue={props.queue} />}
      >
        <PuzzleGameLog
          entries={entries()}
          onSelectEntry={props.onSelectEntry}
        />
      </Show>
    </Activity>
  );
}
