import { Handles } from '@libs/test-ids-shared-ts/handles';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import {
  Collection,
  CollectionContext,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import {
  Page,
  type ScreenRefreshHandler,
} from '@pkgs/ui-semantic-client-ts/semantic-page';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { Availability } from '@pkgs/ui-semantic-client-ts/semantic-status';
import {
  Indicator,
  ValueExplanation,
} from '@pkgs/ui-semantic-client-ts/semantic-status';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { type ConnectionCause, connectionStateOf } from './connection-cause';
import {
  useConnectionExplanation,
  useConnectionStatusLabel,
  useLastSyncedLabel,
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

export type ConnectionScreenViewProps = DiagnosticsSectionProps & {
  readonly cause: ConnectionCause;
  readonly lastSyncedAtMs: number | null;
  readonly onCheckAgain: () => void;
  /** Ends the person's choice to work offline; offered only while it is on. */
  readonly onWorkOnline?: (() => void) | undefined;
  readonly onRefresh?: ScreenRefreshHandler | undefined;
};

function topicOf(
  cause: ConnectionCause
): 'connected' | 'connectivity' | 'disconnected' {
  if (cause === 'connected') return 'connected';
  return cause === 'checking' ? 'connectivity' : 'disconnected';
}

function StatusSection(props: {
  readonly connection: ConnectionScreenViewProps;
}): JSX.Element {
  const { t } = useLingui();
  const statusLabel = useConnectionStatusLabel();
  const lastConnected = useLastSyncedLabel();
  return (
    <Collection scope="topic" title={t`Status`}>
      <Entry
        behavior="read"
        topic={topicOf(props.connection.cause)}
        title={statusLabel(props.connection.cause)}
        description={<ConnectionExplanation cause={props.connection.cause} />}
        control={
          <Indicator
            subject="connection"
            state={dotOf(props.connection.cause)}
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
        value={lastConnected(props.connection.lastSyncedAtMs)}
        valueKind="timestamp"
      />
    </Collection>
  );
}

function NextStep(props: {
  readonly connection: ConnectionScreenViewProps;
}): JSX.Element {
  const { t } = useLingui();
  const workOnline = () =>
    props.connection.cause === 'workingOffline'
      ? props.connection.onWorkOnline
      : undefined;
  return (
    <CollectionContext>
      <Section purpose="commands">
        <Show
          when={workOnline()}
          fallback={
            <Action
              scope="workflow"
              purpose={
                props.connection.cause === 'connected'
                  ? 'alternative'
                  : 'primary'
              }
              task="refresh"
              label={t`Check again`}
              pending={props.connection.cause === 'checking'}
              pendingLabel={t`Checking…`}
              disabled={props.connection.cause === 'workingOffline'}
              run={props.connection.onCheckAgain}
              dataSet={{ testid: 'connection-check-again' }}
            />
          }
        >
          {(run) => (
            <Action
              scope="workflow"
              label={t`Work online`}
              run={run()}
              dataSet={{ testid: 'connection-work-online' }}
            />
          )}
        </Show>
      </Section>
    </CollectionContext>
  );
}

function OfflineSection(): JSX.Element {
  const { t } = useLingui();
  return (
    <Collection
      scope="topic"
      title={t`Without a connection`}
      dataSet={{ testid: Handles.connectionWithoutConnection }}
    >
      <Entry
        behavior="read"
        title={t`Keeps working`}
        description={t`Your spaces, solo games and preferences keep working on this device. Changes sync when you reconnect.`}
      />
      <Entry
        behavior="read"
        title={t`Has to wait`}
        description={t`Signing in, finding people and playing with others need a connection.`}
      />
    </Collection>
  );
}

/** Presentational Connection status screen: the status in words, the one thing to do about it, what works offline, then troubleshooting. */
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
      <StatusSection connection={props} />
      <NextStep connection={props} />
      <OfflineSection />
      <DiagnosticsSection
        perfEnabled={props.perfEnabled}
        onNavigate={props.onNavigate}
      />
    </Page>
  );
}
