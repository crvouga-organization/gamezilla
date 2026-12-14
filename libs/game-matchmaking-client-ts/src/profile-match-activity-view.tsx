import { GameReference } from '@pkgs/collab-ui-client-ts/space-directory';
import { dateTimeFormat } from '@pkgs/intl-format-client-ts/intl-format';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import {
  drawRegion,
  type QueryRegion,
} from '@pkgs/sync-engine-client-ts/query-region';
import { Summary } from '@pkgs/ui-records-client-ts/summary';
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Empty } from '@pkgs/ui-semantic-client-ts/semantic-state';
import { Status } from '@pkgs/ui-semantic-client-ts/semantic-status';
import type { JSX } from '@solidjs/web';
import { createMemo, For, Match, Show, Switch } from 'solid-js';
import { MatchResultsNotDownloaded } from './match-results-not-downloaded';
import {
  MatchActivityPlaceholder,
  MatchSection,
} from './profile-match-placeholders';
import { SavedResultsCaption } from './saved-results-caption';

export type MatchActivityEntry = {
  readonly game: string;
  readonly gameId: string | null;
  readonly result: 'won' | 'lost' | 'draw';
  readonly started: string;
};
export type MatchActivityValues = {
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

function MatchRecord(props: {
  readonly state: Extract<MatchActivityState, { kind: 'ready' }>;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Section purpose="directory">
      <MatchSection title={<Trans>Match stats</Trans>}>
        <SavedResultsCaption notice={props.state.notice} />
        <Summary
          state="ready"
          label={t`Match stats`}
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
          fallback={
            <Section purpose="results">
              <Empty
                scope="section"
                subject="matchmaking"
                title={<Trans>No finished matches yet</Trans>}
                body={<Trans>Find an opponent in a space to play one.</Trans>}
                dataSet={{ testid: 'profile-match-activity-empty' }}
              />
            </Section>
          }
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
  readonly onRetry: () => void;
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
  readonly onRetry: () => void;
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
