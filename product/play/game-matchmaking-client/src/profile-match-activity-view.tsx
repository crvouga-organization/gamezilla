import { dateTimeFormat } from '@platform/intl-format-client/intl-format';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import type {
  QueryRegion,
  SavedResultsNotice,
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
import { type Accessor, createMemo, For, Match, Show, Switch } from 'solid-js';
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

type Retry = () => Promise<unknown>;
type Missing = 'offline' | 'failed';

function missing(region: QueryRegion<unknown>): Missing | null {
  return region.kind === 'not_downloaded' && region.sync !== 'downloading'
    ? region.sync
    : null;
}

function savedNotices({ stats, history }: MatchActivityState) {
  const record = stats.kind === 'ready' ? stats.notice : null;
  const recent = history.kind === 'ready' ? history.notice : null;
  if (
    record &&
    record.kind === recent?.kind &&
    record.validatedAt === recent.validatedAt
  ) {
    return { shared: record, stats: null, history: null, retry: 'shared' };
  }

  // A missing section already offers the same refresh. Otherwise the first
  // failed refresh gets the retry, even when the saved dates differ.
  let retry: keyof MatchActivityState | null = null;
  if (!missing(stats) && !missing(history)) {
    if (record?.kind === 'failed') retry = 'stats';
    else if (recent?.kind === 'failed') retry = 'history';
  }
  return { shared: null, stats: record, history: recent, retry };
}

function MatchNotice(props: {
  readonly notice: SavedResultsNotice | null;
  readonly retry: Retry | undefined;
}): JSX.Element {
  const { i18n } = useLingui();
  const outdated = () =>
    props.notice?.kind === 'failed' && props.retry
      ? { date: props.notice.validatedAt, retry: props.retry }
      : null;
  return (
    <Show
      when={outdated()}
      fallback={<SavedResultsCaption notice={props.notice} />}
    >
      {(saved) => (
        <Failure
          read="outdated"
          scope="section"
          asOf={dateTimeFormat(i18n().locale, {
            dateStyle: 'medium',
            timeStyle: 'short',
          }).format(new Date(saved().date))}
          retry={saved().retry}
          dataSet={{ testid: 'profile-saved-results' }}
        />
      )}
    </Show>
  );
}

function missingPartTitle(part: keyof MatchActivityState, reason: Missing) {
  if (part === 'stats')
    return reason === 'offline' ? (
      <Trans>Match stats aren’t on this device yet</Trans>
    ) : (
      <Trans>Match stats couldn’t load</Trans>
    );
  return reason === 'offline' ? (
    <Trans>Match history isn’t on this device yet</Trans>
  ) : (
    <Trans>Match history couldn’t load</Trans>
  );
}

function MatchResultRegion<T>(props: {
  readonly part: keyof MatchActivityState;
  readonly state: QueryRegion<T>;
  readonly onRetry: Retry;
  readonly notice: JSX.Element;
  readonly children: (values: Accessor<T>) => JSX.Element;
}): JSX.Element {
  const { t } = useLingui();
  const stats = () => props.part === 'stats';
  const values = createMemo(() =>
    props.state.kind === 'ready' ? props.state.values : null
  );
  return (
    <MatchSection title={stats() ? t`Match stats` : t`Recent match activity`}>
      <Switch
        fallback={
          stats() ? <MatchStatsPlaceholder /> : <MatchHistoryPlaceholder />
        }
      >
        <Match when={missing(props.state)}>
          {(reason) => (
            <Failure
              read="absent"
              scope="section"
              title={missingPartTitle(props.part, reason())}
              offline={reason() === 'offline'}
              retry={props.onRetry}
            />
          )}
        </Match>
        <Match when={props.state.kind === 'denied'}>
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
        </Match>
        <Match when={values()}>
          {(result) => (
            <>
              {props.notice}
              {props.children(result)}
            </>
          )}
        </Match>
      </Switch>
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

function bothMissing({ stats, history }: MatchActivityState) {
  const record = missing(stats);
  const recent = missing(history);
  return record && recent ? { record, recent } : null;
}

function missingBothTitle(record: Missing, recent: Missing) {
  if (record !== recent) {
    return record === 'offline' ? (
      <Trans>
        Match stats aren’t on this device yet. Match history couldn’t load.
      </Trans>
    ) : (
      <Trans>
        Match stats couldn’t load. Match history isn’t on this device yet.
      </Trans>
    );
  }
  return record === 'offline' ? (
    <Trans>Match stats and history aren’t on this device yet</Trans>
  ) : (
    <Trans>Match stats and history couldn’t load</Trans>
  );
}

type ActivityProps = {
  readonly state: MatchActivityState;
  readonly onRetry: Retry;
};

function MatchSections(props: ActivityProps): JSX.Element {
  const notices = createMemo(() => savedNotices(props.state));
  const notice = (part: keyof MatchActivityState | 'shared') => (
    <MatchNotice
      notice={notices()[part]}
      retry={notices().retry === part ? props.onRetry : undefined}
    />
  );
  return (
    <Section purpose="directory">
      {notice('shared')}
      <MatchResultRegion
        part="stats"
        state={props.state.stats}
        onRetry={props.onRetry}
        notice={notice('stats')}
      >
        {(counts) => <MatchFigures counts={counts()} />}
      </MatchResultRegion>
      <MatchResultRegion
        part="history"
        state={props.state.history}
        onRetry={props.onRetry}
        notice={notice('history')}
      >
        {(recent) => <RecentMatches recent={recent()} />}
      </MatchResultRegion>
    </Section>
  );
}

/** A person's all-time match record and recent finishes have separate audiences. */
export function ProfileMatchActivityView(props: ActivityProps): JSX.Element {
  return (
    <Switch fallback={<MatchSections {...props} />}>
      <Match when={bothEmpty(props.state)}>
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
      </Match>
      <Match
        when={
          props.state.stats.kind === 'denied' &&
          props.state.history.kind === 'denied'
        }
      >
        <MatchSection title={<Trans>Matches</Trans>}>
          <Empty
            scope="section"
            subject="private"
            title={<Trans>Match stats and history are private</Trans>}
            dataSet={{ testid: 'profile-match-activity-denied' }}
          />
        </MatchSection>
      </Match>
      <Match when={bothMissing(props.state)}>
        {(parts) => (
          <MatchSection title={<Trans>Matches</Trans>}>
            <Failure
              read="absent"
              scope="section"
              title={missingBothTitle(parts().record, parts().recent)}
              offline={
                parts().record === 'offline' || parts().recent === 'offline'
              }
              retry={props.onRetry}
            />
          </MatchSection>
        )}
      </Match>
    </Switch>
  );
}
