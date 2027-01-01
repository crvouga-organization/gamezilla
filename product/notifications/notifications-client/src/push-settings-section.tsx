import { useLingui } from '@platform/lingui-solid-client/macro';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import type { PushSwitch } from './push-switch';
import { usePushSwitch } from './push-switch-context';
import { PushSwitchRow } from './push-switch-row';

function TurnOffEverywhere(props: { readonly push: PushSwitch }): JSX.Element {
  const { t } = useLingui();
  const pending = () => props.push.pending?.() === 'everywhere';
  const failed = () => props.push.failedEverywhere?.() === true;
  return (
    <Show when={props.push.otherDevices?.() || pending() || failed()}>
      <Entry
        behavior="perform"
        title={
          pending()
            ? t`Turning off notifications on all devices…`
            : failed()
              ? t`Try again`
              : t`Turn off notifications on all devices`
        }
        description={
          failed()
            ? t`Couldn’t turn off notifications on all devices.`
            : t`You can turn them back on one device at a time.`
        }
        valueKind="progress"
        topic="notifications"
        disabled={Boolean(props.push.pending?.())}
        run={() => void props.push.change(false, true)}
      />
    </Show>
  );
}

/** Notification settings are absent unless the server offers push. */
export function PushSettingsSection(): JSX.Element {
  const { t } = useLingui();
  const push = usePushSwitch();
  return (
    <Show when={push()}>
      {(found) => (
        <Collection
          scope="topic"
          title={t`Notifications`}
          summary={t`While the app is closed`}
        >
          <PushSwitchRow
            push={found()}
            testId={Handles.notifyDeviceInSettings}
          />
          <TurnOffEverywhere push={found()} />
        </Collection>
      )}
    </Show>
  );
}
