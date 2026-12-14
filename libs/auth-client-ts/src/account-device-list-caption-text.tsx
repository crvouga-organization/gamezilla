import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import type { JSX } from '@solidjs/web';
import { createMemo } from 'solid-js';
import type { AccountDeviceView } from './account-device-view';
import { formatDeviceListCaption } from './device-parsers';

export type AccountDeviceListCaptionTextProps = {
  readonly device: AccountDeviceView;
  readonly context?: 'directory' | 'detail';
};

/** Secondary line for device list rows (OS + last seen). */
export function AccountDeviceListCaptionText(
  props: AccountDeviceListCaptionTextProps
): JSX.Element {
  const label = createMemo(() =>
    formatDeviceListCaption({
      osName: props.device.osName,
      osVersion: props.device.osVersion,
      lastSeenAt: props.device.lastSeenAt,
      createdAt: props.device.createdAt,
    })
  );
  return (
    <Narrative
      purpose={props.context === 'directory' ? 'recordName' : 'citation'}
    >
      {label()}
    </Narrative>
  );
}
