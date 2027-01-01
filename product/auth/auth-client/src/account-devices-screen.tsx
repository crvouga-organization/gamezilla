import { createSteadyEffect } from '@platform/clock-client/steady';
import { useAppLifecycle, useClipboard } from '@platform/device-client/solid';
import { useScreenActive } from '@platform/solid-context-client/screen-activity';
import { createSubscriptionSignal } from '@platform/solid-context-client/subscription-signal';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import type { ServerDemand } from '@platform/sync-engine-snapshots-client/server-demand';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo } from 'solid-js';
import { useIsSignedIn } from './access-facts';
import { AccountDevicesScreenView } from './account-devices-screen-view';
import { useSignInModal } from './auth-modals-context';
import { useAccountDevices } from './use-account-devices';
import { useMyAccountId } from './use-current-user';
import { useSignOutEverywhere } from './use-sign-out-everywhere';

const DEVICE_QUERIES = ['ownDevices', 'ownAccountDevices'] as const;

function useDeviceUpdates(
  accountId: Accessor<string | null>,
  demand: ServerDemand | undefined
) {
  const sync = useSyncEngine();
  const active = useScreenActive();
  const lifecycle = useAppLifecycle();
  const available = createSubscriptionSignal({
    getSnapshot: () => lifecycle.isForeground() && lifecycle.isOnline(),
    subscribe: lifecycle.subscribe,
  });
  const viewing = () =>
    active() && available() && sync.paintReady() ? accountId() : null;
  const canRefresh = () => viewing() !== null && !sync.status().upgradeRequired;
  createSteadyEffect(viewing, (account) => {
    if (account === null) return;
    const release = demand?.holdLiveSocket('account-devices');
    const lists = DEVICE_QUERIES.map((name) =>
      sync.subscribeQuery(name, {}, { asksAgain: true })
    );
    return () => {
      for (const list of lists) list.unsubscribe();
      release?.();
    };
  });
  const refresh = () => {
    if (!canRefresh()) return;
    for (const name of DEVICE_QUERIES)
      sync.subscribeQuery(name, {}, { asksAgain: true }).unsubscribe();
  };
  return {
    failed: () =>
      !available() || !sync.status().online || sync.status().lastError !== null,
    canRefresh,
    refresh,
  };
}

/** `/more/account/devices`: wires `AccountDevicesScreenView` to sync. */
export function AccountDevicesScreen(
  props: { readonly serverDemand?: ServerDemand | undefined } = {}
): JSX.Element {
  const router = useRouter();
  const accountId = useMyAccountId();
  const signedIn = useIsSignedIn();
  const signIn = useSignInModal();
  const clipboard = useClipboard();
  const everywhere = useSignOutEverywhere();
  const scopedAccountId = createMemo(() => (signedIn() ? accountId() : null));
  const updates = useDeviceUpdates(scopedAccountId, props.serverDemand);
  const devices = useAccountDevices(scopedAccountId);
  const status = () => {
    if (!signedIn() || accountId() === null) return 'signedOut';
    return devices.isLoading() ? 'loading' : 'ready';
  };
  return (
    <AccountDevicesScreenView
      status={status()}
      devices={devices.devices()}
      accountId={accountId() ?? ''}
      syncFailed={updates.failed()}
      onRefresh={updates.canRefresh() ? updates.refresh : undefined}
      onSignIn={() => signIn.open()}
      onOpenDevice={(deviceId) =>
        router.push(`/more/account/device/${deviceId}`)
      }
      copy={(text) => clipboard.writeText(text)}
      signingOutEverywhere={everywhere.confirming()}
      onSignOutEverywhere={everywhere.open}
      onCancelSignOutEverywhere={everywhere.close}
      onConfirmSignOutEverywhere={everywhere.confirm}
    />
  );
}
