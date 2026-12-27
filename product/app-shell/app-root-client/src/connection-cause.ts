import type { OriginAvailabilityPhase } from '@platform/http-client-shared/origin-availability';
import type { Availability } from '@platform/ui-semantic-client/semantic-status';

export type ConnectionCause =
  | 'connected'
  | 'checking'
  | 'workingOffline'
  | 'deviceOffline'
  | 'unreachable';

export type ConnectionState = 'connected' | 'missing' | 'checking';

export function resolveConnectionCause(args: {
  readonly workingOffline: boolean;
  readonly deviceOnline: boolean;
  readonly origin: OriginAvailabilityPhase;
  readonly syncLive: boolean;
}): ConnectionCause {
  if (args.workingOffline) return 'workingOffline';
  if (!args.deviceOnline) return 'deviceOffline';
  if (args.origin === 'available' || args.syncLive) return 'connected';
  if (args.origin === 'probing') return 'checking';
  return 'unreachable';
}

export function causeBeforeAsking(cause: ConnectionCause): ConnectionCause {
  return cause === 'checking' ? 'connected' : cause;
}

export function connectionStateOf(cause: ConnectionCause): ConnectionState {
  if (cause === 'connected') return 'connected';
  if (cause === 'checking') return 'checking';
  return 'missing';
}

export const connectionAvailability: Readonly<
  Record<ConnectionCause, Availability>
> = {
  connected: 'online',
  checking: 'pending',
  workingOffline: 'offline',
  deviceOffline: 'offline',
  unreachable: 'warning',
};
