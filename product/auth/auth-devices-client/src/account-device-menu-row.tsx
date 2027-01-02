import { Entry } from '@platform/ui-semantic-client/semantic-collection';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import type { AccountDeviceView } from '@product/auth-client/account-device-view';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { AccountDeviceCurrentBadge } from './account-device-current-badge';
import { AccountDeviceListCaptionText } from './account-device-list-caption-text';
import { AccountDeviceListTitleText } from './account-device-list-title-text';

export type AccountDeviceMenuRowProps = {
  readonly device: AccountDeviceView;
  readonly onOpenDevice: (deviceId: string) => void;
};

export function AccountDeviceMenuRow(
  props: AccountDeviceMenuRowProps
): JSX.Element {
  return (
    <Entry
      behavior="visit"
      title={
        <Section purpose="identity">
          <AccountDeviceListTitleText
            device={props.device}
            context="directory"
          />
          <AccountDeviceCurrentBadge current={props.device.current} />
        </Section>
      }
      description={
        <Section purpose="unit">
          <AccountDeviceListCaptionText device={props.device} />
        </Section>
      }
      topic={
        props.device.platform?.toLowerCase() === 'web' ? 'browsers' : 'devices'
      }
      href={`/more/account/device/${props.device.id}`}
      navigate={() => props.onOpenDevice(props.device.id)}
      dataSet={{ testid: Handles.accountDevice(props.device.id) }}
    />
  );
}
