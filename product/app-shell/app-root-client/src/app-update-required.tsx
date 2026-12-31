import { deferredComponent } from '@platform/async-client/deferred-component';
import { useOptionalClientEnv } from '@product/app-env-client/client-env-context';
import { reloadApp } from '@product/app-root-shared/reload-app';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import { useSyncStatus } from './sync-status-context';
import { applyGameUpdate } from './wall-offline-play';

const AppUpdateRequiredBannerView = deferredComponent(
  () => import('./app-update-required-view'),
  'AppUpdateRequiredBannerView',
  { fallback: () => null, whenMissing: 'reach-the-boundary' }
);

export function AppUpdateRequiredBanner(): JSX.Element {
  const env = useOptionalClientEnv();
  const syncStatus = useSyncStatus();
  const [dismissed, setDismissed] = createSignal(false);
  const visible = (): boolean => syncStatus().upgradeRequired && !dismissed();
  return (
    <Show when={visible()}>
      <AppUpdateRequiredBannerView
        visible
        onDismiss={() => setDismissed(true)}
        onUpdate={() =>
          void applyGameUpdate(() =>
            env !== undefined ? env.hardReload('/') : reloadApp()
          )
        }
      />
    </Show>
  );
}
