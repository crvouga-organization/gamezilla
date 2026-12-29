import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { usePushSwitch } from './push-switch-context';
import { PushSwitchRow } from './push-switch-row';

/** Notices for this device, among the preferences. Absent unless the server sends them. */
export function PushSettingsRow(): JSX.Element {
  const push = usePushSwitch();
  return (
    <Show when={push()}>
      {(found) => (
        <PushSwitchRow push={found()} testId={Handles.notifyDeviceInSettings} />
      )}
    </Show>
  );
}
