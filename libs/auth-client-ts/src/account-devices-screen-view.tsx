import { Handles } from '@libs/test-ids-shared-ts/handles';
import { Plural, Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import {
  Collection,
  CollectionContext,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Phrase } from '@pkgs/ui-semantic-client-ts/semantic-content';
import type { ClipboardCopy } from '@pkgs/ui-semantic-client-ts/semantic-field';
import { Transfer } from '@pkgs/ui-semantic-client-ts/semantic-field';
import { Directory, Page } from '@pkgs/ui-semantic-client-ts/semantic-page';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Empty, Loading } from '@pkgs/ui-semantic-client-ts/semantic-state';

import type { JSX } from '@solidjs/web';
import { For, Match, Show, Switch } from 'solid-js';
import { AccountDeviceMenuRow } from './account-device-menu-row';
import type { AccountDeviceView } from './account-device-view';
import { AccountSyncErrorNotice } from './account-sync-error-notice';

export type AccountDevicesStatus = 'signedOut' | 'loading' | 'ready';

export type AccountDevicesScreenViewProps = {
  readonly status: AccountDevicesStatus;
  /** The account's devices, current device first. */
  readonly devices: readonly AccountDeviceView[];
  readonly accountId: string;
  /** The first sync failed, so only this device may be listed. */
  readonly syncFailed: boolean;
  readonly onSignIn: () => void;
  readonly onOpenDevice: (deviceId: string) => void;
  /** Writes the account id to the clipboard. */
  readonly copy: ClipboardCopy;
};

function DevicesSignInPrompt(props: { onSignIn: () => void }): JSX.Element {
  const { t } = useLingui();
  return (
    <Empty
      scope="page"
      subject="device"
      title={<Trans>Sign in to see your devices</Trans>}
      body={
        <Trans>Every install signed into your account shows up here.</Trans>
      }
      action={{ label: t`Sign in`, onClick: () => props.onSignIn() }}
      dataSet={{ testid: Handles.accountDevicesSignIn }}
    />
  );
}

function AccountDevicesList(props: {
  readonly account: AccountDevicesScreenViewProps;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Section purpose="directory">
      <AccountSyncErrorNotice failed={props.account.syncFailed}>
        <Trans>
          Couldn't reach the server yet, so only this device is listed.
        </Trans>
      </AccountSyncErrorNotice>
      <Collection
        scope="topic"
        title={
          <Phrase purpose="citation" testId={Handles.accountDevicesCount}>
            <Plural
              value={props.account.devices.length}
              one="# device"
              other="# devices"
            />
          </Phrase>
        }
        note={<Trans>Tap a device for details.</Trans>}
      >
        <For each={props.account.devices}>
          {(device) => (
            <AccountDeviceMenuRow
              device={device}
              onOpenDevice={props.account.onOpenDevice}
            />
          )}
        </For>
      </Collection>
      <CollectionContext>
        <Transfer
          purpose="identifier"
          label={<Trans>Account ID</Trans>}
          value={props.account.accountId}
          copy={(text) => props.account.copy(text)}
          explanation={t`Tap to copy`}
        />
      </CollectionContext>
    </Section>
  );
}

const DEVICES_TRAIL = () => [
  { name: <Trans>Profile</Trans>, href: '/profile' as const },
  { name: <Trans>Settings</Trans>, href: '/more' as const },
  { name: <Trans>Account</Trans>, href: '/more/account' as const },
  { name: <Trans>Devices</Trans> },
];

function DevicesPlaceholder(props: {
  readonly account: Pick<AccountDevicesScreenViewProps, 'status' | 'onSignIn'>;
}): JSX.Element {
  return (
    <Switch
      fallback={
        <Empty
          scope="page"
          subject="device"
          title={<Trans>No devices yet</Trans>}
          body={<Trans>Devices appear here after they sign in.</Trans>}
        />
      }
    >
      <Match when={props.account.status === 'signedOut'}>
        <DevicesSignInPrompt onSignIn={props.account.onSignIn} />
      </Match>
      <Match when={props.account.status === 'loading'}>
        <Loading scope="page" caption={<Trans>Loading your devices…</Trans>} />
      </Match>
    </Switch>
  );
}

/**
 * `/more/account/devices`, presentational: every install signed into the
 * account, or why none are listed (signed out, loading, none yet).
 * `AccountDevicesScreen` reads the devices from sync.
 */
export function AccountDevicesScreenView(
  props: AccountDevicesScreenViewProps
): JSX.Element {
  return (
    <Show
      when={props.status === 'ready' && props.devices.length > 0}
      fallback={
        <Directory route="account-devices" trail={DEVICES_TRAIL()}>
          <DevicesPlaceholder account={props} />
        </Directory>
      }
    >
      <Page purpose="settings" route="account-devices" trail={DEVICES_TRAIL()}>
        <AccountDevicesList account={props} />
      </Page>
    </Show>
  );
}
