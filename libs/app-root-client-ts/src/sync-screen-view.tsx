import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import type { SyncEngineStatus } from '@pkgs/sync-engine-client-ts/sync-status';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import {
  Collection,
  CollectionContext,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Page } from '@pkgs/ui-semantic-client-ts/semantic-page';
import { Alert } from '@pkgs/ui-semantic-client-ts/semantic-state';
import type { Availability } from '@pkgs/ui-semantic-client-ts/semantic-status';
import {
  CurrentValue,
  Indicator,
} from '@pkgs/ui-semantic-client-ts/semantic-status';

import type { JSX } from '@solidjs/web';
import { type Accessor, Show } from 'solid-js';

export function connectionDotStatus(
  connection: SyncEngineStatus['connection'],
  hasError: boolean
): Availability {
  if (hasError) return 'warning';
  if (connection === 'connected') return 'online';
  if (connection === 'disconnected') return 'offline';
  return 'pending';
}

function lastErrorOf(status: SyncEngineStatus): string | null {
  return status.lastError !== null && status.lastError.length > 0
    ? status.lastError
    : null;
}

function useConnectionLabel(
  status: Accessor<SyncEngineStatus>
): Accessor<string> {
  const { t } = useLingui();
  return () => {
    const c = status().connection;
    if (c === 'disconnected') return t`Disconnected`;
    if (c === 'connecting') return t`Connecting`;
    if (c === 'syncing') return t`Syncing`;
    return t`Connected`;
  };
}

function StateSection(props: {
  readonly status: SyncEngineStatus;
}): JSX.Element {
  const { t } = useLingui();
  const yesNo = (v: boolean): string => (v ? t`Yes` : t`No`);
  const lastError = (): string | null => lastErrorOf(props.status);
  return (
    <Collection scope="topic" title={<Trans>State</Trans>}>
      <Entry
        behavior="read"
        title={t`Online`}
        control={<CurrentValue value={yesNo(props.status.online)} />}
        dataSet={{ testid: 'sync-online' }}
      />
      <Entry
        behavior="read"
        title={t`Has synced`}
        control={<CurrentValue value={yesNo(props.status.hasSynced)} />}
        dataSet={{ testid: 'sync-has-synced' }}
      />
      <Entry
        behavior="read"
        title={t`Has ever synced`}
        control={<CurrentValue value={yesNo(props.status.hasEverSynced)} />}
      />
      <Entry
        behavior="read"
        title={t`Last error`}
        control={
          <CurrentValue value={lastError() === null ? t`None` : t`See below`} />
        }
      />
    </Collection>
  );
}

function LastErrorNotice(props: {
  readonly status: SyncEngineStatus;
}): JSX.Element {
  return (
    <Show when={lastErrorOf(props.status)}>
      {(err) => (
        <CollectionContext>
          <Alert severity="error" dataSet={{ testid: 'sync-last-error' }}>
            <Narrative purpose="cause">{err()}</Narrative>
          </Alert>
        </CollectionContext>
      )}
    </Show>
  );
}

export type SyncScreenViewProps = {
  readonly status: SyncEngineStatus;
  readonly refusedChanges?: JSX.Element;
  readonly onRetry: () => void;
};

/** Presentational Sync diagnostics screen displaying sync engine state, refused changes, and a retry action. */
export function SyncScreenView(props: SyncScreenViewProps): JSX.Element {
  const { t } = useLingui();
  const connectionLabel = useConnectionLabel(() => props.status);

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
      <Collection scope="topic" title={<Trans>Connection</Trans>}>
        <Entry
          behavior="read"
          title={t`Status`}
          control={
            <CurrentValue
              value={connectionLabel()}
              trailing={
                <Indicator
                  subject="connection"
                  state={connectionDotStatus(
                    props.status.connection,
                    lastErrorOf(props.status) !== null
                  )}
                />
              }
            />
          }
        />
      </Collection>
      <StateSection status={props.status} />
      <CollectionContext>
        <Action
          purpose="alternative"
          label={t`Retry sync`}
          task="refresh"
          run={() => props.onRetry()}
          dataSet={{ testid: 'sync-retry' }}
        />
      </CollectionContext>
      <LastErrorNotice status={props.status} />
      {props.refusedChanges}
    </Page>
  );
}
