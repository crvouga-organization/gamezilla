import { useLingui } from '@platform/lingui-solid-client/macro';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { usePushSwitch } from './push-switch-context';
import { PushSwitchRow } from './push-switch-row';

/** Notices for this device, among the settings. Absent unless the server sends them. */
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
          <Show when={found().otherDevices?.()}>
            <Entry
              behavior="perform"
              title={t`Turn off notifications on all devices`}
              topic="notifications"
              run={() => void found().change(false, true)}
            />
          </Show>
        </Collection>
      )}
    </Show>
  );
}
