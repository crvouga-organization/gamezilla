import { Section } from '@platform/ui-semantic-client/semantic-section';
import type { Availability } from '@platform/ui-semantic-client/semantic-status';
import { SettledConnection } from '@platform/ui-semantic-client/testing/examples';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import {
  type ConnectionCause,
  connectionAvailability,
} from './connection-cause';
import { useConnectionNoticeLabel } from './connection-copy';
import type { OfflineNetworkController } from './offline-network-controller';
import { OfflinePreferenceProvider } from './offline-preference';
import { WorkOfflineStatus } from './work-offline-status';

const DEVICE_OFFLINE_CONNECTIONS: readonly unknown[] = [
  'offline',
  'needed',
  'offline-local',
];

function argOf(args: unknown, name: string): unknown {
  return typeof args === 'object' && args !== null
    ? Reflect.get(args, name)
    : undefined;
}

export function storyConnectionCause(
  args: unknown,
  table?: unknown
): ConnectionCause {
  const connection = argOf(args, 'connection') ?? argOf(table, 'connection');
  if (connection === 'chosen-offline') return 'workingOffline';
  const offline =
    argOf(args, 'online') === false ||
    argOf(args, 'offline') === true ||
    argOf(args, 'connectivity') === 'offline' ||
    DEVICE_OFFLINE_CONNECTIONS.includes(connection);
  return offline ? 'deviceOffline' : 'connected';
}

export function storyConnectivityStatus(cause: ConnectionCause): Availability {
  return connectionAvailability[cause];
}

function fixedOfflineChoice(offline: boolean): OfflineNetworkController {
  return {
    isOffline: () => offline,
    setOffline: () => undefined,
    subscribe: () => () => undefined,
    ready: () => Promise.resolve(),
    persisted: () => Promise.resolve(),
  };
}

export function StoryAppStatus(props: {
  readonly cause: ConnectionCause;
}): JSX.Element {
  return (
    <OfflinePreferenceProvider
      controller={fixedOfflineChoice(props.cause === 'workingOffline')}
    >
      <Section purpose="bar">
        <WorkOfflineStatus />
        <ConnectionStatusIndicator cause={props.cause} />
      </Section>
    </OfflinePreferenceProvider>
  );
}

export function ConnectionStatusIndicator(props: {
  cause: ConnectionCause;
}): JSX.Element {
  const describe = useConnectionNoticeLabel();
  return (
    <SettledConnection
      cause={props.cause}
      describe={describe}
      testId={Handles.statusConnectionMissing}
    />
  );
}
