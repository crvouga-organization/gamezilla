import { Handles } from '@libs/test-ids-shared-ts/handles';
import {
  Entry,
  EntryOperation,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Subject } from '@pkgs/ui-semantic-client-ts/semantic-state';
import type { JSX } from '@solidjs/web';
import { AccountDeviceCurrentBadge } from './account-device-current-badge';
import { AccountDeviceListCaptionText } from './account-device-list-caption-text';
import { AccountDeviceListTitleText } from './account-device-list-title-text';
import { AccountDeviceSessionCaptionText } from './account-device-session-caption-text';
import type { AccountDeviceView } from './account-device-view';

export type AccountDeviceMenuRowProps = {
  readonly device: AccountDeviceView;
  readonly onOpenDevice: (deviceId: string) => void;
};

export function AccountDeviceMenuRow(
  props: AccountDeviceMenuRowProps
): JSX.Element {
  return (
    <Entry
      behavior="open"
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
          <AccountDeviceListCaptionText
            device={props.device}
            context="directory"
          />
          <AccountDeviceSessionCaptionText device={props.device} />
        </Section>
      }
      identity={<Subject subject="device" />}
      control={<EntryOperation operation="visit" />}
      run={() => props.onOpenDevice(props.device.id)}
      dataSet={{ testid: Handles.accountDevice(props.device.id) }}
    />
  );
}
