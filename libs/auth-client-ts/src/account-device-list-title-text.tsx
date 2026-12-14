import { Phrase } from '@pkgs/ui-semantic-client-ts/semantic-content';
import type { JSX } from '@solidjs/web';
import { createMemo } from 'solid-js';
import type { AccountDeviceView } from './account-device-view';
import { formatDeviceListTitle } from './device-parsers';

export type AccountDeviceListTitleTextProps = {
  readonly device: AccountDeviceView;
  readonly context?: 'directory' | 'detail';
};

/** Primary label for a device row — name → model → "Device <id…>" fallback. */
export function AccountDeviceListTitleText(
  props: AccountDeviceListTitleTextProps
): JSX.Element {
  const label = createMemo(() =>
    formatDeviceListTitle({
      deviceId: props.device.id,
      deviceName: props.device.deviceName,
      deviceBrand: props.device.deviceBrand,
      deviceModelName: props.device.deviceModelName,
    })
  );
  return (
    <Phrase purpose={props.context === 'directory' ? 'recordName' : 'citation'}>
      {label()}
    </Phrase>
  );
}
