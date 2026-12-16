import { Handles } from '@libs/test-ids-shared-ts/handles';
import { dateTimeFormat } from '@pkgs/intl-format-client-ts/intl-format';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { useLingui as useLinguiRuntime } from '@pkgs/lingui-solid-client-ts/runtime';
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import {
  Page,
  type ScreenRefreshHandler,
} from '@pkgs/ui-semantic-client-ts/semantic-page';
import type { Availability } from '@pkgs/ui-semantic-client-ts/semantic-status';
import {
  CurrentValue,
  Indicator,
  ValueExplanation,
} from '@pkgs/ui-semantic-client-ts/semantic-status';
import type { JSX } from '@solidjs/web';
import { type ConnectionCause, connectionStateOf } from './connection-cause';
import {
  useConnectionExplanation,
  useConnectionStatusLabel,
} from './connection-copy';
import {
  DiagnosticsSection,
  type DiagnosticsSectionProps,
} from './diagnostics-section';

const CONNECTION_CAUSES: readonly ConnectionCause[] = [
  'checking',
  'connected',
  'workingOffline',
  'deviceOffline',
  'unreachable',
];

function ConnectionExplanation(props: {
  readonly cause: ConnectionCause;
}): JSX.Element {
  const explanation = useConnectionExplanation();
  return (
    <ValueExplanation
      possibilities={CONNECTION_CAUSES}
      current={props.cause}
      describe={explanation}
    />
  );
}

function dotOf(cause: ConnectionCause): Availability {
  if (cause === 'connected') return 'online';
  if (cause === 'checking') return 'pending';
  if (cause === 'unreachable') return 'warning';
  return 'offline';
}

function useLastConnectedLabel(): (atMs: number | null) => string {
  const { t } = useLingui();
  const { i18n } = useLinguiRuntime();
  return (atMs) =>
    atMs === null
      ? t`Not yet`
      : dateTimeFormat(i18n().locale, {
          dateStyle: 'medium',
          timeStyle: 'short',
        }).format(new Date(atMs));
}

export type ConnectionScreenViewProps = DiagnosticsSectionProps & {
  readonly cause: ConnectionCause;
  readonly lastSyncedAtMs: number | null;
  readonly onCheckAgain: () => void;
  readonly onRefresh?: ScreenRefreshHandler | undefined;
};

function ConnectionSection(props: {
  readonly connection: ConnectionScreenViewProps;
}): JSX.Element {
  const { t } = useLingui();
  const statusLabel = useConnectionStatusLabel();
  const lastConnected = useLastConnectedLabel();
  return (
    <Collection
      scope="topic"
      title={t`Connection`}
      note={<ConnectionExplanation cause={props.connection.cause} />}
    >
      <Entry
        behavior="read"
        title={t`Status`}
        control={
          <CurrentValue
            value={statusLabel(props.connection.cause)}
            trailing={
              <Indicator
                subject="connection"
                state={dotOf(props.connection.cause)}
              />
            }
          />
        }
        dataSet={{
          testid: Handles.connectionState(
            connectionStateOf(props.connection.cause)
          ),
        }}
      />
      <Entry
        behavior="read"
        title={t`Last connected`}
        control={
          <CurrentValue
            value={lastConnected(props.connection.lastSyncedAtMs)}
          />
        }
      />
      <Entry
        behavior="perform"
        title={t`Check again`}
        topic="checkConnection"
        disabled={props.connection.cause === 'workingOffline'}
        run={props.connection.onCheckAgain}
        dataSet={{ testid: 'connection-check-again' }}
      />
      <Entry
        behavior="read"
        title={t`What works offline`}
        description={t`Your spaces, solo games and preferences keep working on this device. Changes sync when you reconnect. Signing in, finding people and playing with others need a connection.`}
        dataSet={{ testid: Handles.connectionWithoutConnection }}
      />
    </Collection>
  );
}

/** Presentational Settings screen showing connection status, offline capabilities, and diagnostics links. */
export function ConnectionScreenView(
  props: ConnectionScreenViewProps
): JSX.Element {
  return (
    <Page
      purpose="settings"
      route="connection"
      onRefresh={props.onRefresh}
      trail={[
        { name: <Trans>Profile</Trans>, href: '/profile' },
        { name: <Trans>Settings</Trans>, href: '/more' },
        { name: <Trans>Connection status</Trans> },
      ]}
    >
      <ConnectionSection connection={props} />
      <DiagnosticsSection
        perfEnabled={props.perfEnabled}
        onNavigate={props.onNavigate}
      />
    </Page>
  );
}
