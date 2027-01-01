import { dateTimeFormat } from '@platform/intl-format-client/intl-format';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  drawRegion,
  type QueryRegion,
} from '@platform/sync-engine-snapshots-client/query-region';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Empty, Failure } from '@platform/ui-semantic-client/semantic-state';
import { Status } from '@platform/ui-semantic-client/semantic-status';
import { GameReference } from '@product/collab-ui-client/space-directory';
import type { MatchRecordCounts } from '@product/game-matchmaking-shared/profile-match-queries';
import { Summary } from '@product/ui-records-client/summary';
import type { JSX } from '@solidjs/web';
import { createMemo, For, Match, Show, Switch } from 'solid-js';
import {
  MatchHistoryPlaceholder,
  MatchSection,
  MatchStatsPlaceholder,
} from './profile-match-placeholders';
import { SavedResultsCaption } from './saved-results-caption';

type MatchActivityEntry = {
  readonly game: string;
  readonly gameId: string | null;
  readonly result: 'won' | 'lost' | 'draw';
  readonly started: string;
};
export type MatchActivityState = {
  readonly stats: QueryRegion<MatchRecordCounts>;
  readonly history: QueryRegion<readonly MatchActivityEntry[]>;
};

function MatchActivityRow(props: {
  readonly entry: MatchActivityEntry;
}): JSX.Element {
  const { i18n, t } = useLingui();
  const date = createMemo(() =>
    dateTimeFormat(i18n().locale, {
      dateStyle: 'medium',
    }).format(new Date(props.entry.started))
  );
  return (
    <Entry
      behavior="read"
      identity={<GameReference gameId={props.entry.gameId} />}
      title={props.entry.game}
      description={t`Started ${date()}`}
      value={
        <Switch>
          <Match when={props.entry.result === 'won'}>
            <Status label={<Trans>Won</Trans>} meaning="success" />
          </Match>
          <Match when={props.entry.result === 'lost'}>
            <Status label={<Trans>Lost</Trans>} meaning="neutral" />
          </Match>
          <Match when={props.entry.result === 'draw'}>
            <Status label={<Trans>Draw</Trans>} meaning="info" />
          </Match>
        </Switch>
      }
    />
  );
}

function MatchFigures(props: {
  readonly counts: MatchRecordCounts;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Show
      when={props.counts.finished > 0}
      fallback={
        <Empty
          scope="section"
          subject="matchmaking"
          title={<Trans>No match stats yet</Trans>}
          body={
            <Trans>Wins and draws will appear after the first match.</Trans>
          }
        />
      }
    >
      <Summary
        state="ready"
        label={t`Match stats`}
        figures={[
          {
            label: <Trans>Finished</Trans>,
            value: props.counts.finished,
            testId: 'profile-matches-finished',
          },
          {
            label: <Trans>Wins</Trans>,
            value: props.counts.won,
            testId: 'profile-matches-won',
          },
          {
            label: <Trans>Draws</Trans>,
            value: props.counts.drawn,
            testId: 'profile-matches-drawn',
          },
        ]}
      />
    </Show>
  );
}

function RecentMatches(props: {
  readonly recent: readonly MatchActivityEntry[];
}): JSX.Element {
  return (
    <Show
      when={props.recent.length > 0}
      fallback={
        <Empty
          scope="section"
          subject="matchmaking"
          title={<Trans>No recent matches</Trans>}
          body={<Trans>Finished matches will appear here.</Trans>}
          dataSet={{ testid: 'profile-match-activity-empty' }}
        />
      }
    >
      <Collection
        scope="sequence"
        dataSet={{ testid: 'profile-match-activity-feed' }}
      >
        <For each={props.recent}>
          {(entry) => <MatchActivityRow entry={entry} />}
        </For>
      </Collection>
    </Show>
  );
}

function unavailableTitle(part: keyof MatchActivityState, offline: boolean) {
  if (part === 'stats')
    return offline ? (
      <Trans>Match stats aren’t on this device yet</Trans>
    ) : (
      <Trans>Match stats couldn’t load</Trans>
    );
  return offline ? (
    <Trans>Match history isn’t on this device yet</Trans>
  ) : (
    <Trans>Match history couldn’t load</Trans>
  );
}

function MatchResultRegion<T>(props: {
  readonly part: keyof MatchActivityState;
  readonly state: QueryRegion<T>;
  readonly onRetry: () => Promise<unknown>;
  readonly children: (values: T) => JSX.Element;
}): JSX.Element {
  const { t } = useLingui();
  const stats = () => props.part === 'stats';
  const pending = () =>
    stats() ? <MatchStatsPlaceholder /> : <MatchHistoryPlaceholder />;
  return (
    <MatchSection title={stats() ? t`Match stats` : t`Recent match activity`}>
      {drawRegion(props.state, {
        reading: pending,
        notDownloaded: (sync) => {
          if (sync === 'downloading') return pending();
          const offline = sync === 'offline';
          return (
            <Failure
              read="absent"
              scope="section"
              title={unavailableTitle(props.part, offline)}
              offline={offline}
              retry={props.onRetry}
            />
          );
        },
        denied: () => (
          <Empty
            scope="section"
            subject="private"
            title={stats() ? t`Stats are private` : t`Match history is private`}
            dataSet={{
              testid: stats()
                ? 'profile-match-stats-denied'
                : 'profile-match-activity-denied',
            }}
          />
        ),
        ready: (result) => (
          <>
            <SavedResultsCaption notice={result.notice} />
            {props.children(result.values)}
          </>
        ),
      })}
    </MatchSection>
  );
}

function bothEmpty({ stats, history }: MatchActivityState) {
  return (
    stats.kind === 'ready' &&
    stats.values.finished === 0 &&
    stats.notice === null &&
    history.kind === 'ready' &&
    history.values.length === 0 &&
    history.notice === null
  );
}

/** A person's all-time match record and recent finishes have separate audiences. */
export function ProfileMatchActivityView(props: {
  readonly state: MatchActivityState;
  readonly onRetry: () => Promise<unknown>;
}): JSX.Element {
  const stats = createMemo(() => props.state.stats);
  const history = createMemo(() => props.state.history);
  return (
    <Show
      when={!bothEmpty(props.state)}
      fallback={
        <MatchSection title={<Trans>Match stats</Trans>}>
          <Section purpose="results">
            <Empty
              scope="section"
              subject="matchmaking"
              title={<Trans>No matches yet</Trans>}
              body={<Trans>Find an opponent in a space to play one.</Trans>}
              dataSet={{ testid: 'profile-match-activity-empty' }}
            />
          </Section>
        </MatchSection>
      }
    >
      <Section purpose="directory">
        <MatchResultRegion part="stats" state={stats()} onRetry={props.onRetry}>
          {(counts) => <MatchFigures counts={counts} />}
        </MatchResultRegion>
        <MatchResultRegion
          part="history"
          state={history()}
          onRetry={props.onRetry}
        >
          {(recent) => <RecentMatches recent={recent} />}
        </MatchResultRegion>
      </Section>
    </Show>
  );
}
