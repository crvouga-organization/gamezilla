import { Plural, Trans, useLingui } from '@platform/lingui-solid-client/macro';
import type { SyncEngineStatus } from '@platform/sync-engine-snapshots-client/sync-status';
import {
  Action,
  type Operation,
  useOperation,
} from '@platform/ui-semantic-client/semantic-action';
import {
  Collection,
  CollectionContext,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { Page } from '@platform/ui-semantic-client/semantic-page';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import type { Availability } from '@platform/ui-semantic-client/semantic-status';
import {
  CurrentValue,
  Indicator,
  ValueExplanation,
} from '@platform/ui-semantic-client/semantic-status';

import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { useLastSyncedLabel } from './connection-copy';

type SyncSummary =
  | 'problem'
  | 'deviceOffline'
  | 'notSyncing'
  | 'neverSynced'
  | 'connecting'
  | 'syncing'
  | 'connected';

const SYNC_SUMMARIES: readonly SyncSummary[] = [
  'problem',
  'deviceOffline',
  'notSyncing',
  'neverSynced',
  'connecting',
  'syncing',
  'connected',
];

function hasSyncError(status: SyncEngineStatus): boolean {
  return status.lastError !== null && status.lastError.length > 0;
}

function summaryOf(status: SyncEngineStatus): SyncSummary {
  if (hasSyncError(status)) return 'problem';
  if (!status.online) return 'deviceOffline';
  if (status.connection === 'disconnected')
    return status.hasEverSynced ? 'notSyncing' : 'neverSynced';
  if (status.connection === 'connecting' || status.connection === 'idle')
    return 'connecting';
  return status.connection === 'connected' && status.hasSynced
    ? 'connected'
    : 'syncing';
}

function stalled(summary: SyncSummary): boolean {
  return (
    summary === 'problem' ||
    summary === 'notSyncing' ||
    summary === 'neverSynced'
  );
}

function dotOf(summary: SyncSummary): Availability {
  if (summary === 'problem') return 'warning';
  if (summary === 'connected') return 'online';
  if (summary === 'connecting' || summary === 'syncing') return 'pending';
  return 'offline';
}

function useSummaryTitle(): (summary: SyncSummary) => string {
  const { t } = useLingui();
  return (summary) => {
    if (summary === 'problem') return t`Sync hit a problem`;
    if (summary === 'deviceOffline') return t`This device is offline`;
    if (summary === 'notSyncing') return t`Not syncing right now`;
    if (summary === 'neverSynced') return t`Not synced yet`;
    if (summary === 'connecting') return t`Connecting…`;
    if (summary === 'syncing') return t`Syncing…`;
    return t`Connected`;
  };
}

function useSummaryExplanation(): (summary: SyncSummary) => string {
  const { t } = useLingui();
  return (summary) => {
    if (summary === 'problem')
      return t`Pending changes stay on this device. The app will try again.`;
    if (summary === 'deviceOffline')
      return t`Pending changes stay on this device until you reconnect.`;
    if (summary === 'notSyncing' || summary === 'neverSynced')
      return t`Pending changes stay on this device until sync resumes.`;
    if (summary === 'connecting') return t`Getting ready to sync.`;
    if (summary === 'syncing') return t`Sending and receiving updates.`;
    return t`This device syncs automatically.`;
  };
}

function UnsavedChanges(props: {
  readonly count: number;
  readonly children: JSX.Element;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Collection
      scope="topic"
      title={t`Needs review`}
      dataSet={{ testid: Handles.refusedChangesElsewhere }}
    >
      <Entry
        behavior="read"
        title={
          <Plural
            value={props.count}
            one="# change wasn’t saved"
            other="# changes weren’t saved"
          />
        }
        description={t`Sync now checks for updates. It can’t save a rejected change.`}
        control={
          <Indicator subject="service" name={t`Needs review`} state="warning" />
        }
        dataSet={{ testid: 'sync-summary' }}
      />
      {props.children}
    </Collection>
  );
}

function SummarySection(props: {
  readonly status: SyncEngineStatus;
  readonly needsReview: boolean;
}): JSX.Element {
  const { t } = useLingui();
  const title = useSummaryTitle();
  const explanation = useSummaryExplanation();
  const lastSynced = useLastSyncedLabel();
  const summary = (): SyncSummary => summaryOf(props.status);
  return (
    <Collection
      scope="topic"
      title={props.needsReview ? t`Connection` : t`Status`}
    >
      <Entry
        behavior="read"
        topic="synchronize"
        title={title(summary())}
        description={
          <Show when={!props.needsReview}>
            <ValueExplanation
              possibilities={SYNC_SUMMARIES}
              current={summary()}
              describe={explanation}
            />
          </Show>
        }
        control={<Indicator subject="connection" state={dotOf(summary())} />}
        dataSet={{
          testid: props.needsReview ? 'sync-connection' : 'sync-summary',
        }}
      />
      <Entry
        behavior="read"
        title={t`Last synced`}
        control={
          <CurrentValue
            purpose="detail"
            value={lastSynced(props.status.lastSyncedAtMs)}
          />
        }
      />
    </Collection>
  );
}

function useConnectionLabel(): (
  connection: SyncEngineStatus['connection']
) => string {
  const { t } = useLingui();
  return (connection) => {
    if (connection === 'disconnected') return t`Disconnected`;
    if (connection === 'connecting' || connection === 'idle')
      return t`Connecting`;
    if (connection === 'syncing') return t`Syncing`;
    return t`Connected`;
  };
}

function DetailsSection(props: {
  readonly status: SyncEngineStatus;
  readonly needsReview: boolean;
}): JSX.Element {
  const { t } = useLingui();
  const connectionLabel = useConnectionLabel();
  const yesNo = (v: boolean): string => (v ? t`Yes` : t`No`);
  return (
    <Collection scope="topic" title={<Trans>Details</Trans>}>
      <Entry
        behavior="read"
        title={t`Server connection`}
        control={
          <CurrentValue
            purpose="status"
            value={connectionLabel(props.status.connection)}
          />
        }
      />
      <Entry
        behavior="read"
        title={t`Device online`}
        control={
          <CurrentValue purpose="status" value={yesNo(props.status.online)} />
        }
        dataSet={{ testid: 'sync-online' }}
      />
      <Entry
        behavior="read"
        title={t`Synced since opening`}
        control={
          <CurrentValue
            purpose="status"
            value={yesNo(props.status.hasSynced)}
          />
        }
        dataSet={{ testid: 'sync-has-synced' }}
      />
      <Show when={!props.needsReview || hasSyncError(props.status)}>
        <Entry
          behavior="read"
          title={t`Last sync error`}
          control={
            <CurrentValue
              purpose="detail"
              value={
                hasSyncError(props.status) ? t`Sync couldn’t finish` : t`None`
              }
            />
          }
          dataSet={{ testid: 'sync-last-error' }}
        />
      </Show>
    </Collection>
  );
}

export type SyncScreenViewProps = {
  readonly status: SyncEngineStatus;
  readonly refusedCount?: number;
  readonly refusedChanges?: JSX.Element;
  /** Asks for updates; resolves with how syncing stands afterwards. */
  readonly onRetry: () => Promise<SyncEngineStatus>;
};

function useSyncNow(props: SyncScreenViewProps): Operation {
  const { t } = useLingui();
  const title = useSummaryTitle();
  let found: SyncSummary = 'problem';
  return useOperation({
    operation: async (allowDeparture) => {
      allowDeparture();
      found = 'problem';
      const status = await props.onRetry();
      found = summaryOf(status);
      if (found !== 'connected') throw new Error(`Syncing ended as ${found}`);
    },
    get labels() {
      return {
        idle: t`Sync now`,
        loading: t`Syncing…`,
        success: t`Checked for updates`,
        error: title(found),
      };
    },
  });
}

/** A successful sync can still include changes the server refused. */
export function SyncScreenView(props: SyncScreenViewProps): JSX.Element {
  const syncNow = useSyncNow(props);
  const count = () => props.refusedCount ?? 0;
  return (
    <Page
      purpose="settings"
      route="sync"
      trail={[
        { name: <Trans>Profile</Trans>, href: '/profile' },
        { name: <Trans>Settings</Trans>, href: '/more' },
        {
          name: <Trans>Connection status</Trans>,
          href: '/more/troubleshooting',
        },
        { name: <Trans>Sync</Trans> },
      ]}
    >
      <Show when={count() > 0}>
        <UnsavedChanges count={count()}>{props.refusedChanges}</UnsavedChanges>
      </Show>
      <SummarySection status={props.status} needsReview={count() > 0} />
      <CollectionContext>
        <Section purpose="commands">
          <Action
            scope="workflow"
            purpose={
              count() === 0 && stalled(summaryOf(props.status))
                ? 'primary'
                : 'alternative'
            }
            task="refresh"
            operation={syncNow}
            dataSet={{ testid: 'sync-retry' }}
          />
        </Section>
      </CollectionContext>
      <DetailsSection status={props.status} needsReview={count() > 0} />
    </Page>
  );
}
