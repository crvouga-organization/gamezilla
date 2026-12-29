import type { SyncConnectionState } from '@platform/sync-engine-snapshots-client/sync-status';
import type { Availability } from '@platform/ui-semantic-client/semantic-status';

export function resolveConnectivityStatus(args: {
  readonly browserOnline: boolean;
  readonly workingOffline?: boolean;
  readonly syncOnline: boolean;
  readonly syncError: boolean;
  readonly connection: SyncConnectionState;
  readonly hasSynced: boolean;
}): Availability {
  if (args.workingOffline) return 'offline';
  const live =
    args.connection === 'connected' &&
    args.hasSynced &&
    args.syncOnline &&
    !args.syncError;
  if (live) return 'online';
  if (!args.browserOnline) return 'offline';
  if (args.syncError || !args.syncOnline) return 'warning';
  if (args.connection === 'idle') return 'online';
  return 'pending';
}
