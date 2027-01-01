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

function sharedNotice({ stats, history }: MatchActivityState) {
  if (stats.kind !== 'ready' || history.kind !== 'ready') return null;
  return stats.notice &&
    stats.notice.kind === history.notice?.kind &&
    stats.notice.validatedAt === history.notice.validatedAt
    ? stats.notice
    : null;
}

function MatchNotice(props: {
  readonly notice: SavedResultsNotice | null;
  readonly retry: Retry | undefined;
}): JSX.Element {
  const { i18n } = useLingui();
  return (
    <Show
      when={props.notice?.kind === 'failed' && props.retry}
      fallback={<SavedResultsCaption notice={props.notice} />}
    >
      {(retry) => (
        <Failure
          read="outdated"
          scope="section"
          asOf={dateTimeFormat(i18n().locale, {
            dateStyle: 'medium',
            timeStyle: 'short',
          }).format(new Date(props.notice.validatedAt))}
          retry={retry()}
          dataSet={{ testid: 'profile-saved-results' }}
        />
      )}
    </Show>
  );
}

function unavailableTitle(part: keyof MatchActivityState, reason: Missing) {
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
  return (
    <MatchSection title={stats() ? t`Match stats` : t`Recent match activity`}>
      <Switch fallback={stats() ? <MatchStatsPlaceholder /> : <MatchHistoryPlaceholder />}>
        <Match when={missing(props.state)}>
          {(reason) => (
            <Failure
              read="absent"
              scope="section"
              title={unavailableTitle(props.part, reason())}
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
        <Match when={props.state.kind === 'ready' && props.state}>
          {(result) => (
            <>
              {props.notice}
              {props.children(() => result().values)}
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

function missingTitle(record: Missing, recent: Missing) {
  if (record !== recent) {
    return record === 'offline' ? (
      <Trans>Match stats aren’t on this device yet. Match history couldn’t load.</Trans>
    ) : (
      <Trans>Match stats couldn’t load. Match history isn’t on this device yet.</Trans>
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
  const stats = createMemo(() => props.state.stats);
  const history = createMemo(() => props.state.history);
  const shared = createMemo(() => sharedNotice(props.state));
  // A missing section already offers the same refresh. Otherwise the first
  // stale section owns it, even if the two saved dates differ.
  const notice = (part: keyof MatchActivityState) => {
    const state = props.state[part];
    if (shared() || state.kind !== 'ready' || !state.notice) return null;
    const record = stats();
    const retryElsewhere = missing(record) || missing(history()) ||
      (part === 'history' && record.kind === 'ready' && record.notice?.kind === 'failed');
    return <MatchNotice notice={state.notice} retry={retryElsewhere ? undefined : props.onRetry} />;
  };
  return (
    <Section purpose="directory">
      <MatchNotice notice={shared()} retry={props.onRetry} />
      <MatchResultRegion part="stats" state={stats()} onRetry={props.onRetry} notice={notice('stats')}>
        {(counts) => <MatchFigures counts={counts()} />}
      </MatchResultRegion>
      <MatchResultRegion part="history" state={history()} onRetry={props.onRetry} notice={notice('history')}>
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
      <Match when={props.state.stats.kind === 'denied' && props.state.history.kind === 'denied'}>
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
        {(missing) => (
          <MatchSection title={<Trans>Matches</Trans>}>
            <Failure
              read="absent"
              scope="section"
              title={missingTitle(missing().record, missing().recent)}
              offline={missing().record === 'offline' || missing().recent === 'offline'}
              retry={props.onRetry}
            />
          </MatchSection>
        )}
      </Match>
    </Switch>
  );
}
