import { Heading } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';

import type { JSX } from '@solidjs/web';
import { AccountDeviceCurrentBadge } from './account-device-current-badge';
import { AccountDeviceListTitleText } from './account-device-list-title-text';
import type { AccountDeviceView } from './account-device-view';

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
