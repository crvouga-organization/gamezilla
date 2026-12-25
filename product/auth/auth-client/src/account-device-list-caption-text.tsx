import { useLingui } from '@platform/lingui-solid-client/macro';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import type { AccountDeviceView } from './account-device-view';
import {
  deviceGivenName,
  formatDay,
  formatModelLine,
  formatOsLine,
  knownOrNull,
} from './device-parsers';

export type AccountDeviceListCaptionTextProps = {
  readonly device: AccountDeviceView;
};

function hardwareLine(device: AccountDeviceView): string | null {
  const model = knownOrNull(
    formatModelLine(device.deviceBrand, device.deviceModelName)
  );
  const named = (device.deviceName?.trim() ?? '').length > 0;
  const os = knownOrNull(formatOsLine(device.osName, device.osVersion));
  const parts = [named ? model : null, os].filter((part) => part !== null);
  return parts.length === 0 ? null : parts.join(' · ');
}

/**
 * The two facts that tell one device from another in the list, each on one
 * line: what it is, then when it was last used (or, for this device, how
 * long its sign-in lasts).
 */
export function AccountDeviceListCaptionText(
  props: AccountDeviceListCaptionTextProps
): JSX.Element {
  const { t } = useLingui();
  const hardware = () =>
    deviceGivenName(props.device) === null && props.device.osVersion === null
      ? null
      : hardwareLine(props.device);
  const activity = (): string => {
    const device = props.device;
    const expires = formatDay(device.latestSessionExpiresAt);
    if (device.current) {
      return expires === null ? t`Signed in` : t`Signed in until ${expires}`;
    }
    const last = formatDay(device.lastSeenAt);
    if (last !== null) return t`Last active ${last}`;
    const added = formatDay(device.createdAt);
    return added === null ? t`Not active yet` : t`Added ${added}`;
  };
  return (
    <>
      <Show when={hardware()}>
        {(line) => <Narrative purpose="recordName">{line()}</Narrative>}
      </Show>
      <Narrative purpose="recordName">{activity()}</Narrative>
    </>
  );
}
