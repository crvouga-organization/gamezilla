import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import type { SyncEngineStatus } from '@platform/sync-engine-client/sync-status';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Collection,
  CollectionContext,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { Phrase } from '@platform/ui-semantic-client/semantic-content';
import { Page } from '@platform/ui-semantic-client/semantic-page';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import type { Availability } from '@platform/ui-semantic-client/semantic-status';
import {
  Indicator,
  ValueExplanation,
} from '@platform/ui-semantic-client/semantic-status';

import type { JSX } from '@solidjs/web';
import { useLastSyncedLabel } from './connection-copy';

type SyncSummary =
  | 'problem'
  | 'deviceOffline'
  | 'notSyncing'
  | 'neverSynced'
  | 'connecting'
  | 'syncing'
  | 'upToDate';

const SYNC_SUMMARIES: readonly SyncSummary[] = [
  'problem',
  'deviceOffline',
  'notSyncing',
  'neverSynced',
  'connecting',
  'syncing',
  'upToDate',
];

function lastErrorOf(status: SyncEngineStatus): string | null {
  return status.lastError !== null && status.lastError.length > 0
    ? status.lastError
    : null;
}

function summaryOf(status: SyncEngineStatus): SyncSummary {
  if (lastErrorOf(status) !== null) return 'problem';
  if (!status.online) return 'deviceOffline';
  if (status.connection === 'disconnected')
    return status.hasEverSynced ? 'notSyncing' : 'neverSynced';
  if (status.connection === 'connecting') return 'connecting';
  return status.connection === 'connected' && status.hasSynced
    ? 'upToDate'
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
  if (summary === 'upToDate') return 'online';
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
    return t`Up to date`;
  };
}

function useSummaryExplanation(): (summary: SyncSummary) => string {
  const { t } = useLingui();
  return (summary) => {
    if (summary === 'problem')
      return t`Your changes are kept on this device. The app keeps trying on its own.`;
    if (summary === 'deviceOffline')
      return t`Your changes are kept on this device and sync when you reconnect.`;
    if (summary === 'notSyncing' || summary === 'neverSynced')
      return t`Your changes are kept on this device and sync when the connection returns.`;
    if (summary === 'connecting') return t`Getting ready to sync your changes.`;
    if (summary === 'syncing')
      return t`Sending your changes and getting the latest.`;
    return t`Your changes are saved and shared as you make them.`;
  };
}

function SummarySection(props: {
  readonly status: SyncEngineStatus;
}): JSX.Element {
  const { t } = useLingui();
  const title = useSummaryTitle();
  const explanation = useSummaryExplanation();
  const lastSynced = useLastSyncedLabel();
  const summary = (): SyncSummary => summaryOf(props.status);
  return (
    <Collection scope="topic" title={<Trans>Status</Trans>}>
      <Entry
        behavior="read"
        topic="synchronize"
        title={title(summary())}
        description={
          <ValueExplanation
            possibilities={SYNC_SUMMARIES}
            current={summary()}
            describe={explanation}
          />
        }
        control={<Indicator subject="connection" state={dotOf(summary())} />}
        dataSet={{ testid: 'sync-summary' }}
      />
      <Entry
        behavior="read"
        title={t`Last synced`}
        value={lastSynced(props.status.lastSyncedAtMs)}
        valueKind="timestamp"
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
    if (connection === 'connecting') return t`Connecting`;
    if (connection === 'syncing') return t`Syncing`;
    return t`Connected`;
  };
}

function DetailsSection(props: {
  readonly status: SyncEngineStatus;
}): JSX.Element {
  const { t } = useLingui();
  const connectionLabel = useConnectionLabel();
  const yesNo = (v: boolean): string => (v ? t`Yes` : t`No`);
  const lastError = (): string | null => lastErrorOf(props.status);
  return (
    <Collection scope="topic" title={<Trans>Details</Trans>}>
      <Entry
        behavior="read"
        title={t`Server connection`}
        value={connectionLabel(props.status.connection)}
      />
      <Entry
        behavior="read"
        title={t`Device online`}
        value={yesNo(props.status.online)}
        dataSet={{ testid: 'sync-online' }}
      />
      <Entry
        behavior="read"
        title={t`Synced since opening`}
        value={yesNo(props.status.hasSynced)}
        dataSet={{ testid: 'sync-has-synced' }}
      />
      <Entry
        behavior="read"
        title={t`Last error`}
        value={lastError() === null ? t`None` : undefined}
        description={
          lastError() === null ? undefined : (
            <Phrase purpose="cause">{lastError()}</Phrase>
          )
        }
        dataSet={{ testid: 'sync-last-error' }}
      />
    </Collection>
  );
}

export type SyncScreenViewProps = {
  readonly status: SyncEngineStatus;
  readonly refusedChanges?: JSX.Element;
  readonly onRetry: () => void;
};

/**
 * Presentational Sync screen: whether the person's changes are saved, in
 * words, with the one action that asks again; the engine's own state sits
 * beneath for whoever is helping them.
 */
export function SyncScreenView(props: SyncScreenViewProps): JSX.Element {
  const { t } = useLingui();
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
      <SummarySection status={props.status} />
      <CollectionContext>
        <Section purpose="commands">
          <Action
            scope="workflow"
            purpose={
              stalled(summaryOf(props.status)) ? 'primary' : 'alternative'
            }
            label={t`Sync now`}
            task="refresh"
            run={() => props.onRetry()}
            dataSet={{ testid: 'sync-retry' }}
          />
        </Section>
      </CollectionContext>
      <DetailsSection status={props.status} />
      {props.refusedChanges}
    </Page>
  );
}
