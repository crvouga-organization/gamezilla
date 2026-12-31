import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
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
import { Phrase } from '@platform/ui-semantic-client/semantic-content';
import {
  Page,
  type ScreenRefreshHandler,
} from '@platform/ui-semantic-client/semantic-page';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import {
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
  connectionStateOf,
} from './connection-cause';
import { useLastSyncedLabel } from './connection-copy';
import {
  DiagnosticsSection,
  type DiagnosticsSectionProps,
} from './diagnostics-section';

function useConnectionStatusLabel(): (cause: ConnectionCause) => string {
  const { t } = useLingui();
  const productName = isolateName(PRODUCT_NAME);
  return (cause) => {
    if (cause === 'connected') return t`Connected`;
    if (cause === 'checking') return t`Checking…`;
    if (cause === 'workingOffline') return t`Working offline`;
    if (cause === 'deviceOffline') return t`This device is offline`;
    return t`Can’t reach ${productName}`;
  };
}

export function useConnectionExplanation(): (cause: ConnectionCause) => string {
  const { t } = useLingui();
  const productName = isolateName(PRODUCT_NAME);
  return (cause) => {
    if (cause === 'connected')
      return t`${productName} can be reached. What you do is shared with everyone else.`;
    if (cause === 'checking')
      return t`Checking whether ${productName} can be reached.`;
    if (cause === 'workingOffline')
      return t`You chose to work offline. What you do stays on this device until you work online again.`;
    if (cause === 'deviceOffline')
      return t`This device has no internet connection. Check Wi-Fi or mobile data. The app keeps trying on its own.`;
    return t`This device is online, but ${productName} can’t be reached right now. This isn’t something you did. The app keeps trying on its own.`;
  };
}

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

export type ConnectionScreenViewProps = DiagnosticsSectionProps & {
  readonly cause: ConnectionCause;
  readonly lastSyncedAtMs: number | null;
  /** Asks once more; resolves with what the connection turned out to be. */
  readonly onCheckAgain: () => Promise<ConnectionCause>;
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
        title={
          <Phrase purpose="name" update="event">
            {statusLabel(props.connection.cause)}
          </Phrase>
        }
        description={<ConnectionExplanation cause={props.connection.cause} />}
        control={
          <Indicator
            subject="connection"
            state={connectionAvailability[props.connection.cause]}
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

function useConnectionCheck(connection: ConnectionScreenViewProps): Operation {
  const { t } = useLingui();
  const statusLabel = useConnectionStatusLabel();
  let found: ConnectionCause = 'connected';
  return useOperation({
    operation: async (allowDeparture) => {
      allowDeparture();
      found = await connection.onCheckAgain();
      if (found !== 'connected') throw new Error(`The check found ${found}`);
    },
    get labels() {
      return {
        idle: t`Check again`,
        loading: t`Checking…`,
        success: statusLabel('connected'),
        error: statusLabel(found),
      };
    },
  });
}

function NextStep(props: {
  readonly connection: ConnectionScreenViewProps;
}): JSX.Element {
  const { t } = useLingui();
  const check = useConnectionCheck(props.connection);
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
              operation={check}
              pending={props.connection.cause === 'checking'}
              disabled={props.connection.cause === 'workingOffline'}
              dataSet={{ testid: 'connection-check-again' }}
            />
          }
        >
          {(run) => (
            <Action
              purpose="primary"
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
