import { useLingui } from '@platform/lingui-solid-client/macro';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import type { AccountDeviceView } from '@product/auth-client/account-device-view';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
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
 * Keep the hardware and activity on separate lines so a long model or
 * version never crowds out the date.
 */
export function AccountDeviceListCaptionText(
  props: AccountDeviceListCaptionTextProps
): JSX.Element {
  const { t, i18n } = useLingui();
  const dayOf = (value: string | null) => formatDay(value, i18n().locale);
  const hardware = () =>
    deviceGivenName(props.device) === null && props.device.osVersion === null
      ? null
      : hardwareLine(props.device);
  const activity = (): string => {
    const device = props.device;
    const expires = dayOf(device.latestSessionExpiresAt);
    if (device.current) {
      return expires === null ? t`Signed in` : t`Signed in until ${expires}`;
    }
    const last = dayOf(device.lastSeenAt);
    if (last !== null) return t`Last active ${last}`;
    const added = dayOf(device.createdAt);
    return added === null ? t`Not active yet` : t`Added ${added}`;
  };
  return (
    <>
      <Show when={hardware()}>
        {(line) => <Narrative purpose="name">{line()}</Narrative>}
      </Show>
      <Narrative purpose="citation">{activity()}</Narrative>
    </>
  );
}
