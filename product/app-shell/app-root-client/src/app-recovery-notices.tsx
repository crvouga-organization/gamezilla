import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import { AppUpdateRequiredBannerView } from './app-update-required-view';
import { useGameUpdate } from './use-game-update';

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

export function AppRecoveryNotices(props: {
  readonly upgradeRequired: boolean;
  readonly temporaryStorage: boolean;
}): JSX.Element {
  const [dismissed, setDismissed] = createSignal(false);
  const [warned, setWarned] = createSignal(false);
  const required = () => props.upgradeRequired && !dismissed();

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
