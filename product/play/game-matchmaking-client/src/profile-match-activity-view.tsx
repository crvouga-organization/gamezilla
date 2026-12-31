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
import { Empty } from '@platform/ui-semantic-client/semantic-state';
import { Status } from '@platform/ui-semantic-client/semantic-status';
import { GameReference } from '@product/collab-ui-client/space-directory';
import { Summary } from '@product/ui-records-client/summary';
import type { JSX } from '@solidjs/web';
import { createMemo, For, Match, Show, Switch } from 'solid-js';
import { MatchResultsNotDownloaded } from './match-results-not-downloaded';
import {
  MatchActivityPlaceholder,
  MatchSection,
} from './profile-match-placeholders';
import { SavedResultsCaption } from './saved-results-caption';

type MatchActivityEntry = {
  readonly game: string;
  readonly gameId: string | null;
  readonly result: 'won' | 'lost' | 'draw';
  readonly started: string;
};
type MatchActivityValues = {
  readonly finished: number;
  readonly won: number;
  readonly drawn: number;
  readonly recent: readonly MatchActivityEntry[];
};
export type MatchActivityState = QueryRegion<MatchActivityValues>;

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

type ReadyActivity = Extract<MatchActivityState, { kind: 'ready' }>;

function NoMatches(props: { readonly children?: JSX.Element }): JSX.Element {
  return (
    <Section purpose="results">
      {props.children}
      <Empty
        scope="section"
        subject="matchmaking"
        title={<Trans>No matches yet</Trans>}
        body={<Trans>Find an opponent in a space to play one.</Trans>}
        dataSet={{ testid: 'profile-match-activity-empty' }}
      />
    </Section>
  );
}

function MatchRecord(props: { readonly state: ReadyActivity }): JSX.Element {
  const { t } = useLingui();
  return (
    <Show
      when={
        props.state.values.finished > 0 || props.state.values.recent.length > 0
      }
      fallback={
        <MatchSection title={<Trans>Match stats</Trans>}>
          <NoMatches>
            <SavedResultsCaption notice={props.state.notice} />
          </NoMatches>
        </MatchSection>
      }
    >
      <MatchFigures state={props.state} label={t`Match stats`} />
    </Show>
  );
}

function MatchFigures(props: {
  readonly state: ReadyActivity;
  readonly label: string;
}): JSX.Element {
  return (
    <Section purpose="directory">
      <MatchSection title={<Trans>Match stats</Trans>}>
        <SavedResultsCaption notice={props.state.notice} />
        <Summary
          state="ready"
          label={props.label}
          figures={[
            {
              label: <Trans>Finished</Trans>,
              value: props.state.values.finished,
              testId: 'profile-matches-finished',
            },
            {
              label: <Trans>Wins</Trans>,
              value: props.state.values.won,
              testId: 'profile-matches-won',
            },
            {
              label: <Trans>Draws</Trans>,
              value: props.state.values.drawn,
              testId: 'profile-matches-drawn',
            },
          ]}
        />
      </MatchSection>
      <MatchSection title={<Trans>Recent match activity</Trans>}>
        <Show
          when={props.state.values.recent.length > 0}
          fallback={<NoMatches />}
        >
          <Collection
            scope="sequence"
            dataSet={{ testid: 'profile-match-activity-feed' }}
          >
            <For each={props.state.values.recent}>
              {(entry) => <MatchActivityRow entry={entry} />}
            </For>
          </Collection>
        </Show>
      </MatchSection>
    </Section>
  );
}

function MatchRecordPending(props: {
  readonly sync: 'downloading' | 'offline' | 'failed';
  readonly onRetry: () => Promise<unknown>;
}): JSX.Element {
  return (
    <Show
      when={props.sync !== 'downloading' ? props.sync : undefined}
      fallback={<MatchActivityPlaceholder />}
    >
      {(sync) => (
        <MatchSection title={<Trans>Match stats</Trans>}>
          <MatchResultsNotDownloaded sync={sync()} onRetry={props.onRetry} />
        </MatchSection>
      )}
    </Show>
  );
}

/** A person's all-time match record and recent finishes across their games. */
export function ProfileMatchActivityView(props: {
  readonly state: MatchActivityState;
  readonly onRetry: () => Promise<unknown>;
}): JSX.Element {
  return (
    <>
      {drawRegion(props.state, {
        reading: () => <MatchActivityPlaceholder />,
        notDownloaded: (sync) => (
          <MatchRecordPending sync={sync} onRetry={props.onRetry} />
        ),
        denied: () => (
          <Section purpose="results">
            <Empty
              scope="section"
              subject="matchmaking"
              title={<Trans>Match results are unavailable</Trans>}
              body={
                <Trans>This account can’t see match results right now.</Trans>
              }
              dataSet={{ testid: 'profile-match-activity-denied' }}
            />
          </Section>
        ),
        ready: (record) => <MatchRecord state={record} />,
      })}
    </>
  );
}
