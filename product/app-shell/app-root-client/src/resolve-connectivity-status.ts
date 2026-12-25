import type { SyncConnectionState } from '@pkgs/sync-engine-client-ts/sync-status';
import type { Availability } from '@pkgs/ui-semantic-client-ts/semantic-status';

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
  return 'pending';
}
