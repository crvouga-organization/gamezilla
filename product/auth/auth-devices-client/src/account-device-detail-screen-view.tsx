import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import type { ClipboardCopy } from '@platform/ui-semantic-client/semantic-field';
import { Page } from '@platform/ui-semantic-client/semantic-page';

import { Empty, Loading } from '@platform/ui-semantic-client/semantic-state';
import type { AccountDeviceView } from '@product/auth-client/account-device-view';
import type { JSX } from '@solidjs/web';
import { Match, Switch } from 'solid-js';
import { AccountDeviceDetailBody } from './account-device-detail-body';
import { AccountDeviceDetailHeader } from './account-device-detail-header';

export type AccountDeviceDetailScreenViewProps = {
  /**
   * `missingId`: the link names no device. `notFound`: the device is absent
   * from this account's roster. Otherwise the device is loading or shown.
   */
  readonly status: 'missingId' | 'loading' | 'notFound' | 'ready';
  /** The device, when `status` is `ready`. */
  readonly device: AccountDeviceView | null;
  /** Writes the device id to the clipboard. */
  readonly copy: ClipboardCopy;
  /** Opens the list of devices, the way on from a device that is not here. */
  readonly onOpenDevices: () => void;
};

function DeviceMissing(props: {
  readonly body: JSX.Element;
  readonly onOpenDevices: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Empty
      scope="page"
      subject="device"
      dataSet={{ testid: 'account-device-missing' }}
      title={<Trans>Device not found</Trans>}
      body={props.body}
      action={{
        label: t`See your devices`,
        onClick: () => props.onOpenDevices(),
      }}
    />
  );
}

/**
 * `/more/account/device/:deviceId`, presentational: what one device is,
 * when it was used and its id, or why it cannot be shown and the way back. `AccountDeviceDetailScreen`
 * reads the device from sync.
 */
export function AccountDeviceDetailScreenView(
  props: AccountDeviceDetailScreenViewProps
): JSX.Element {
  return (
    <Page
      purpose="settings"
      route="account-device-detail"
      trail={[
        { name: <Trans>Profile</Trans>, href: '/profile' },
        { name: <Trans>Settings</Trans>, href: '/more' },
        {
          name: <Trans>Account</Trans>,
          href: '/more/account',
        },
        { name: <Trans>Devices</Trans>, href: '/more/account/devices' },
        { name: <Trans>Device</Trans> },
      ]}
    >
      <Switch>
        <Match when={props.status === 'missingId'}>
          <DeviceMissing
            body={<Trans>This link does not name a device.</Trans>}
            onOpenDevices={props.onOpenDevices}
          />
        </Match>
        <Match when={props.status === 'loading'}>
          <Loading scope="page" caption={<Trans>Loading device…</Trans>} />
        </Match>
        <Match when={props.status === 'ready' ? props.device : null}>
          {(device) => (
            <>
              <AccountDeviceDetailHeader device={device()} />
              <AccountDeviceDetailBody device={device()} copy={props.copy} />
            </>
          )}
        </Match>
        <Match when={true}>
          <DeviceMissing
            body={
              <Trans>
                It may have signed out, or it hasn't synced to this device yet.
              </Trans>
            }
            onOpenDevices={props.onOpenDevices}
          />
        </Match>
      </Switch>
    </Page>
  );
}
