import { Plural, Trans, useLingui } from '@platform/lingui-solid-client/macro';
import type { SyncEngineStatus } from '@platform/sync-engine-snapshots-client/sync-status';
import { Action } from '@platform/ui-semantic-client/semantic-action';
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

import { isolateName } from '@product/app-root-shared/i18n-boot';
import { PRODUCT_NAME } from '@product/product-identity-shared/product-identity';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import {
  type ConnectionCause,
  connectionAvailability,
} from './connection-cause';
import { useLastSyncedLabel } from './connection-copy';
import { useStatusCheck } from './use-status-check';

type SyncSummary =
  | 'problem'
  | ConnectionCause
  | 'updateRequired'
  | 'notSyncing'
  | 'neverSynced'
  | 'connecting'
  | 'syncing';

const SYNC_SUMMARIES: readonly SyncSummary[] = [
  'problem',
  'deviceOffline',
  'workingOffline',
  'unreachable',
  'checking',
  'updateRequired',
  'notSyncing',
  'neverSynced',
  'connecting',
  'syncing',
  'connected',
];

function hasSyncError(status: SyncEngineStatus): boolean {
  return status.lastError !== null && status.lastError.length > 0;
}

function summaryOf(
  status: SyncEngineStatus,
  cause: ConnectionCause
): SyncSummary {
  if (cause !== 'connected') return cause;
  if (status.upgradeRequired) return 'updateRequired';
  if (hasSyncError(status)) return 'problem';
  if (!status.online) return 'notSyncing';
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
    summary === 'unreachable' ||
    summary === 'notSyncing' ||
    summary === 'neverSynced'
  );
}

function dotOf(summary: SyncSummary): Availability {
  if (summary === 'problem' || summary === 'updateRequired') return 'warning';
  if (summary === 'connecting' || summary === 'syncing') return 'pending';
  if (summary === 'notSyncing' || summary === 'neverSynced') return 'offline';
  return connectionAvailability[summary];
}

function useSummaryTitle(): (summary: SyncSummary) => string {
  const { t } = useLingui();
  const productName = isolateName(PRODUCT_NAME);
  return (summary) => {
    if (summary === 'problem') return t`Sync couldn’t finish`;
    if (summary === 'workingOffline') return t`Sync paused by you`;
    if (summary === 'unreachable') return t`Can’t reach ${productName}`;
    if (summary === 'checking') return t`Checking…`;
    if (summary === 'updateRequired') return t`Update required to sync`;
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
    if (summary === 'unreachable')
      return t`Pending changes stay on this device until the server responds.`;
    if (summary === 'checking') return t`Checking the server connection.`;
    if (summary === 'problem')
      return t`Pending changes stay on this device. The app will try again.`;
    if (summary === 'deviceOffline')
      return t`Pending changes stay on this device until you reconnect.`;
    if (
      summary === 'notSyncing' ||
      summary === 'neverSynced' ||
      summary === 'workingOffline' ||
      summary === 'updateRequired'
    )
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
        description={t`Open a change to review it. Sync now checks for updates only.`}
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
  readonly summary: SyncSummary;
  readonly needsReview: boolean;
}): JSX.Element {
  const { t } = useLingui();
  const title = useSummaryTitle();
  const explanation = useSummaryExplanation();
  const lastSynced = useLastSyncedLabel();
  return (
    <Collection
      scope="topic"
      title={props.needsReview ? t`Connection` : t`Status`}
    >
      <Entry
        behavior="read"
        topic="synchronize"
        title={title(props.summary)}
        description={
          <Show when={!props.needsReview || props.summary !== 'connected'}>
            <ValueExplanation
              possibilities={SYNC_SUMMARIES}
              current={props.summary}
              describe={explanation}
            />
          </Show>
        }
        control={
          <Indicator subject="connection" state={dotOf(props.summary)} />
        }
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

function useConnectionLabel(): (summary: SyncSummary) => string {
  const { t } = useLingui();
  return (summary) => {
    if (summary === 'connected') return t`Connected`;
    if (summary === 'unreachable') return t`Unavailable`;
    if (summary === 'problem') return t`Sync failed`;
    if (summary === 'workingOffline' || summary === 'updateRequired')
      return t`Paused`;
    if (summary === 'checking') return t`Checking…`;
    if (summary === 'connecting') return t`Connecting`;
    if (summary === 'syncing') return t`Syncing`;
    return t`Disconnected`;
  };
}

function DetailsSection(props: {
  readonly status: SyncEngineStatus;
  readonly summary: SyncSummary;
  readonly needsReview: boolean;
}): JSX.Element {
  const { t } = useLingui();
  const connectionLabel = useConnectionLabel();
  const failed = () =>
    props.summary === 'problem' || hasSyncError(props.status);
  const yesNo = (v: boolean): string => (v ? t`Yes` : t`No`);
  return (
    <Collection scope="topic" title={<Trans>Details</Trans>}>
      <Entry
        behavior="read"
        title={t`Server connection`}
        dataSet={{ testid: 'sync-server' }}
        control={
          <CurrentValue
            purpose="status"
            value={connectionLabel(props.summary)}
          />
        }
      />
      <Entry
        behavior="read"
        title={t`Device online`}
        control={
          <CurrentValue
            purpose="status"
            value={
              props.summary === 'workingOffline'
                ? t`Not checked`
                : yesNo(props.summary !== 'deviceOffline')
            }
          />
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
      <Show when={!props.needsReview || failed()}>
        <Entry
          behavior="read"
          title={t`Last sync error`}
          control={
            <CurrentValue
              purpose="detail"
              value={failed() ? t`Sync couldn’t finish` : t`None`}
            />
          }
          dataSet={{ testid: 'sync-last-error' }}
        />
      </Show>
    </Collection>
  );
}

export type SyncScreenViewProps = {
  readonly cause: ConnectionCause;
  readonly onWorkOnline?: (() => void) | undefined;
  readonly status: SyncEngineStatus;
  readonly refusedCount?: number;
  readonly refusedChanges?: JSX.Element;
  /** Asks for updates; resolves with how syncing stands afterwards. */
  readonly onRetry: () => Promise<SyncEngineStatus>;
};

function useSyncNow(props: SyncScreenViewProps) {
  const { t } = useLingui();
  const title = useSummaryTitle();
  const snapshot = (status: SyncEngineStatus) => ({
    state: summaryOf(status, props.cause),
    status,
  });
  return useStatusCheck({
    current: () => snapshot(props.status),
    check: async () => {
      if (props.cause === 'deviceOffline' || props.cause === 'workingOffline')
        return snapshot(props.status);
      const status = await props.onRetry();
      return snapshot(status);
    },
    get failure() {
      return props.cause === 'connected' ? 'problem' : props.cause;
    },
    describe: title,
    get labels() {
      return {
        idle: t`Sync now`,
        loading: t`Syncing…`,
        success: t`Checked for updates`,
      };
    },
  });
}

/** A successful sync can still include changes the server refused. */
export function SyncScreenView(props: SyncScreenViewProps): JSX.Element {
  const { t } = useLingui();
  const { operation, status: result } = useSyncNow(props);
  const summary = () => result().state;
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
      <SummarySection
        summary={summary()}
        status={result().status}
        needsReview={count() > 0}
      />
      <CollectionContext>
        <Section purpose="commands">
          <Show
            when={summary() === 'workingOffline' && props.onWorkOnline}
            fallback={
              <Action
                scope="workflow"
                purpose={
                  count() === 0 && stalled(summary())
                    ? 'primary'
                    : 'alternative'
                }
                task="refresh"
                operation={operation}
                disabled={
                  summary() === 'workingOffline' ||
                  summary() === 'updateRequired'
                }
                dataSet={{ testid: 'sync-retry' }}
              />
            }
          >
            {(run) => (
              <Action
                scope="workflow"
                purpose="primary"
                label={t`Work online`}
                run={run()}
              />
            )}
          </Show>
        </Section>
      </CollectionContext>
      <DetailsSection
        summary={summary()}
        status={result().status}
        needsReview={count() > 0}
      />
    </Page>
  );
}
