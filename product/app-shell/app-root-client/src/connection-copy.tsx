import { createOriginAvailabilitySnapshot } from '@platform/http-context-client/solid';
import { dateTimeFormat } from '@platform/intl-format-client/intl-format';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { useLingui as useLinguiRuntime } from '@platform/lingui-solid-client/runtime';
import type { Availability } from '@platform/ui-semantic-client/semantic-status';
import type { Accessor } from 'solid-js';
import {
  type ConnectionCause,
  resolveConnectionCause,
} from './connection-cause';
import { useOfflinePreference } from './offline-preference';
import { createNetworkOnline } from './use-connectivity';

export function createConnectionCause(
  syncLive: Accessor<boolean> = () => false
): Accessor<ConnectionCause> {
  const online = createNetworkOnline();
  const origin = createOriginAvailabilitySnapshot();
  const { offline } = useOfflinePreference();
  return () =>
    resolveConnectionCause({
      workingOffline: offline(),
      deviceOnline: online(),
      origin: origin().phase,
      syncLive: syncLive(),
    });
}

export function useConnectionNoticeLabel(): (cause: ConnectionCause) => string {
  const { t } = useLingui();
  return (cause) =>
    cause === 'workingOffline'
      ? t`Sync paused by you`
      : t`On this device. Changes sync when connected.`;
}

export function useConnectivityStatusLabel(): (status: Availability) => string {
  const { t } = useLingui();
  return (status) => {
    if (status === 'online') return t`Online`;
    if (status === 'offline') return t`Offline`;
    if (status === 'pending') return t`Syncing`;
    return t`Sync issue`;
  };
}

export function useLastSyncedLabel(): (atMs: number | null) => string {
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
