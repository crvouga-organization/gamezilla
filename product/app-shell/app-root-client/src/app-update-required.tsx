import { deferredComponent } from '@platform/async-client/deferred-component';
import { askBeforeLeaving } from '@platform/browser-client/web-page-lifecycle';
import { createSteadyEffect } from '@platform/clock-client/steady';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { useAppHost } from './embedded-app-context';
import { useSyncStatus } from './sync-status-context';

const AppRecoveryNotices = deferredComponent(
  () => import('./app-recovery-notices'),
  'AppRecoveryNotices',
  { fallback: () => null, whenMissing: 'reach-the-boundary' }
);

export function AppUpdateRequiredBanner(props: {
  readonly temporaryStorage: boolean;
}): JSX.Element {
  const syncStatus = useSyncStatus();
  const host = useAppHost();

  createSteadyEffect(
    () => props.temporaryStorage && host.documentHistory,
    (temporary) => (temporary ? askBeforeLeaving(() => true) : undefined)
  );
  return (
    <Show when={props.temporaryStorage || syncStatus().upgradeRequired}>
      <AppRecoveryNotices
        temporaryStorage={props.temporaryStorage}
        upgradeRequired={syncStatus().upgradeRequired}
      />
    </Show>
  );
}
