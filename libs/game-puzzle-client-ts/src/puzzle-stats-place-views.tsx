import type { PuzzleGameLogEntry } from '@libs/game-puzzle-shared-ts/stats';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Phrase } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Activity } from '@pkgs/ui-semantic-client-ts/semantic-session';
import {
  Empty,
  Loading,
  Subject,
} from '@pkgs/ui-semantic-client-ts/semantic-state';

import type { JSX } from '@solidjs/web';
import { Match, Show, Switch } from 'solid-js';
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

function StatsRows(props: {
  readonly stats: Pick<PuzzleStatsScreenViewProps, 'gameLog' | 'onOpen'>;
}): JSX.Element {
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

/**
 * The `log` place: every puzzle played, newest first; a row opens that
 * puzzle's review.
 */
export function PuzzleStatsLogView(
  props: PuzzleStatsScreenViewProps
): JSX.Element {
  return (
    <Activity
      purpose="report"
      route="puzzle-stats-log"
      title={titleOf(props, () => <Trans>Game log</Trans>)}
      dataSet={{ testid: 'chess-stats-log' }}
      inDocument={props.nested}
    >
      <PuzzleGameLog
        entries={props.gameLog}
        onSelectEntry={props.onSelectEntry}
      />
    </Activity>
  );
}
