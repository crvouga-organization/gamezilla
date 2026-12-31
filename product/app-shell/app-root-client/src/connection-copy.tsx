import { createOriginAvailabilitySnapshot } from '@platform/http-context-client/solid';
import { dateTimeFormat } from '@platform/intl-format-client/intl-format';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { useLingui as useLinguiRuntime } from '@platform/lingui-solid-client/runtime';
import type { Availability } from '@platform/ui-semantic-client/semantic-status';
import { isolateName } from '@product/app-root-shared/i18n-boot';
import { PRODUCT_NAME } from '@product/product-identity-shared/product-identity';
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

export function useConnectionStatusLabel(): (cause: ConnectionCause) => string {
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
