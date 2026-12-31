import { deferredComponent } from '@platform/async-client/deferred-component';
import { askBeforeLeaving } from '@platform/browser-client/web-page-lifecycle';
import { createSteadyEffect } from '@platform/clock-client/steady';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import { useAppHost } from './embedded-app-context';
import { useSyncStatus } from './sync-status-context';
import { useGameUpdate } from './use-game-update';

const AppUpdateRequiredBannerView = deferredComponent(
  () => import('./app-update-required-view'),
  'AppUpdateRequiredBannerView',
  { fallback: () => null, whenMissing: 'reach-the-boundary' }
);

function UpdatePrompt(props: {
  readonly temporaryStorage: boolean;
  readonly dismiss: () => void;
}): JSX.Element {
  const attempt = useGameUpdate();
  return (
    <AppUpdateRequiredBannerView
      visible
      state={attempt.state()}
      temporaryStorage={props.temporaryStorage}
      onDismiss={props.dismiss}
      onUpdate={() => void attempt.update()}
    />
  );
}

export function AppUpdateRequiredBanner(props: {
  readonly temporaryStorage: boolean;
}): JSX.Element {
  const syncStatus = useSyncStatus();
  const host = useAppHost();
  const [dismissed, setDismissed] = createSignal(false);
  const [warned, setWarned] = createSignal(false);
  const required = () => syncStatus().upgradeRequired && !dismissed();

  createSteadyEffect(
    () => props.temporaryStorage && host.documentHistory,
    (temporary) => (temporary ? askBeforeLeaving(() => true) : undefined)
  );
  return (
    <>
      <Show when={required()}>
        <UpdatePrompt
          temporaryStorage={props.temporaryStorage}
          dismiss={() => setDismissed(true)}
        />
      </Show>
      <Show when={props.temporaryStorage && !warned() && !required()}>
        <AppUpdateRequiredBannerView
          visible
          state="temporary"
          onDismiss={() => setWarned(true)}
          onUpdate={() => setWarned(true)}
        />
      </Show>
    </>
  );
}
