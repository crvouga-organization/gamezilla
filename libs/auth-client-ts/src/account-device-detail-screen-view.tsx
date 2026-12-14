import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import type { ClipboardCopy } from '@pkgs/ui-semantic-client-ts/semantic-field';
import { Page } from '@pkgs/ui-semantic-client-ts/semantic-page';

import { Empty, Loading } from '@pkgs/ui-semantic-client-ts/semantic-state';
import type { JSX } from '@solidjs/web';
import { Match, Switch } from 'solid-js';
import { AccountDeviceDetailBody } from './account-device-detail-body';
import { AccountDeviceDetailHeader } from './account-device-detail-header';
import type { AccountDeviceView } from './account-device-view';

export type AccountDeviceDetailScreenViewProps = {
  /**
   * `missingId`: the link names no device. `notFound`: this copy has no row
   * for it. Otherwise the device is still reading or shown.
   */
  readonly status: 'missingId' | 'loading' | 'notFound' | 'ready';
  /** The device, when `status` is `ready`. */
  readonly device: AccountDeviceView | null;
  /** Writes the device id to the clipboard. */
  readonly copy: ClipboardCopy;
};

/**
 * `/more/account/device/:deviceId`, presentational: one device's details,
 * sessions and id, or why it cannot be shown. `AccountDeviceDetailScreen`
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
        { name: <Trans>Device</Trans> },
      ]}
    >
      <Switch>
        <Match when={props.status === 'missingId'}>
          <Empty
            scope="page"
            subject="device"
            title={<Trans>Device not found</Trans>}
            body={<Trans>This link is missing a device id.</Trans>}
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
          <Empty
            scope="page"
            subject="device"
            title={<Trans>Device not found</Trans>}
            body={
              <Trans>
                It may have signed out, or it hasn't synced to this device yet.
              </Trans>
            }
          />
        </Match>
      </Switch>
    </Page>
  );
}
