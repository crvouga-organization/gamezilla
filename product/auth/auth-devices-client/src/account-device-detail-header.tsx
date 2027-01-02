import { Heading } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import type { AccountDeviceView } from '@product/auth-client/account-device-view';
import type { JSX } from '@solidjs/web';
import { AccountDeviceCurrentBadge } from './account-device-current-badge';
import { AccountDeviceListTitleText } from './account-device-list-title-text';

export type AccountDeviceDetailHeaderProps = {
  readonly device: AccountDeviceView;
};

/** Heading row for the device detail page: title + current badge. */
export function AccountDeviceDetailHeader(
  props: AccountDeviceDetailHeaderProps
): JSX.Element {
  return (
    <Section purpose="identity">
      <Heading purpose="device">
        <AccountDeviceListTitleText device={props.device} />
      </Heading>
      <AccountDeviceCurrentBadge current={props.device.current} />
    </Section>
  );
}
