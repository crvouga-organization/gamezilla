import { useLingui } from '@platform/lingui-solid-client/macro';
import { Phrase } from '@platform/ui-semantic-client/semantic-content';
import type { AccountDeviceView } from '@product/auth-client/account-device-view';
import type { JSX } from '@solidjs/web';
import { deviceGivenName } from './device-parsers';

export type AccountDeviceListTitleTextProps = {
  readonly device: AccountDeviceView;
  readonly context?: 'directory' | 'detail';
};

function useDeviceTitle(): (device: AccountDeviceView) => string {
  const { t } = useLingui();
  return (device) => {
    const given = deviceGivenName(device);
    if (given !== null) return given;
    const os = device.osName;
    if (device.platform?.toLowerCase() === 'web') {
      return os === null ? t`Web browser` : t`Web browser on ${os}`;
    }
    return os === null ? t`Unnamed device` : t`${os} device`;
  };
}

/**
 * What a person would call the device: its name, else its model, else what
 * kind of thing it is (a browser on an operating system), never an id.
 */
export function AccountDeviceListTitleText(
  props: AccountDeviceListTitleTextProps
): JSX.Element {
  const title = useDeviceTitle();
  return (
    <Phrase purpose={props.context === 'directory' ? 'name' : 'citation'}>
      {title(props.device)}
    </Phrase>
  );
}
