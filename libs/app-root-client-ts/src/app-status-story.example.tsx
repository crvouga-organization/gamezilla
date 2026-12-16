import { Handles } from '@libs/test-ids-shared-ts/handles';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { Availability } from '@pkgs/ui-semantic-client-ts/semantic-status';
import { SettledConnection } from '@pkgs/ui-semantic-client-ts/testing/examples';
import type { JSX } from '@solidjs/web';
import type { ConnectionCause } from './connection-cause';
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
  const offline =
    argOf(args, 'online') === false ||
    argOf(args, 'offline') === true ||
    argOf(args, 'connectivity') === 'offline' ||
    DEVICE_OFFLINE_CONNECTIONS.includes(
      argOf(args, 'connection') ?? argOf(table, 'connection')
    );
  return offline ? 'deviceOffline' : 'connected';
}

const MENU_STATUS: Readonly<Record<ConnectionCause, Availability>> = {
  connected: 'online',
  checking: 'pending',
  workingOffline: 'offline',
  deviceOffline: 'offline',
  unreachable: 'warning',
};

export function storyConnectivityStatus(cause: ConnectionCause): Availability {
  return MENU_STATUS[cause];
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
      <Section purpose="heading">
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
