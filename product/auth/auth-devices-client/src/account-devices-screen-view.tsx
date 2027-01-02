import { Plural, Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Collection,
  CollectionContext,
} from '@platform/ui-semantic-client/semantic-collection';
import { Phrase } from '@platform/ui-semantic-client/semantic-content';
import type { ClipboardCopy } from '@platform/ui-semantic-client/semantic-field';
import { Transfer } from '@platform/ui-semantic-client/semantic-field';
import { Page } from '@platform/ui-semantic-client/semantic-page';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Empty } from '@platform/ui-semantic-client/semantic-state';
import type { AccountDeviceView } from '@product/auth-client/account-device-view';
import { useAccountRefreshHeading } from '@product/auth-client/account-refresh-heading';
import {
  SignOutEverywhereConfirm,
  SignOutEverywhereRow,
} from '@product/auth-client/sign-out-everywhere';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import { AccountDeviceMenuRow } from './account-device-menu-row';
import { AccountSyncErrorNotice } from './account-sync-error-notice';

type AccountDevicesStatus = 'signedOut' | 'loading' | 'ready';

export type AccountDevicesScreenViewProps = {
  readonly status: AccountDevicesStatus;
  /** The account's devices, current device first. */
  readonly devices: readonly AccountDeviceView[];
  readonly accountId: string;
  /** Only previously saved devices may be shown. */
  readonly syncFailed: boolean;
  readonly onRefresh?: (() => void) | undefined;
  readonly onSignIn: () => void;
  readonly onOpenDevice: (deviceId: string) => void;
  /** Writes the account id to the clipboard. */
  readonly copy: ClipboardCopy;
  /** The sign-out-everywhere confirmation is open. */
  readonly signingOutEverywhere: boolean;
  readonly onSignOutEverywhere: () => void;
  readonly onCancelSignOutEverywhere: () => void;
  /** Ends every session; rejects when it could not. */
  readonly onConfirmSignOutEverywhere: () => Promise<void>;
};

function DevicesSignInPrompt(props: { onSignIn: () => void }): JSX.Element {
  const { t } = useLingui();
  return (
    <Empty
      scope="page"
      subject="device"
      title={<Trans>Sign in to see your devices</Trans>}
      body={
        <Trans>
          Every phone, tablet and browser signed in to your account is listed
          here.
        </Trans>
      }
      action={{ label: t`Sign in`, onClick: () => props.onSignIn() }}
      dataSet={{ testid: Handles.accountDevicesSignIn }}
    />
  );
}

function UnrecognisedDeviceRemedy(props: {
  readonly onSignOutEverywhere: () => void;
}): JSX.Element {
  return (
    <Collection
      scope="topic"
      title={<Trans>Don't recognise a device?</Trans>}
      note={
        <Trans>
          This signs out every device, including this one. Then sign in again on
          the devices you use.
        </Trans>
      }
    >
      <SignOutEverywhereRow onOpen={props.onSignOutEverywhere} />
    </Collection>
  );
}

type DeviceListProps = {
  readonly account: AccountDevicesScreenViewProps;
  readonly heading: ReturnType<typeof useAccountRefreshHeading>;
  readonly refresh: (() => void) | undefined;
};

function DeviceListCheck(
  props: Pick<DeviceListProps, 'refresh' | 'heading'>
): JSX.Element {
  return (
    <Show
      when={props.refresh}
      keyed
      fallback={
        <Trans>
          Some devices may be missing. We'll check again when you reconnect.
        </Trans>
      }
    >
      {(refresh) => (
        <>
          <Phrase purpose="citation" update="event">
            <Show
              when={props.heading.requested()}
              fallback={
                <Trans>
                  Couldn't update this list. Some devices may be missing.
                </Trans>
              }
            >
              <Trans>
                Refresh requested. Some devices may still be missing.
              </Trans>
            </Show>
          </Phrase>
          <Action
            scope="item"
            purpose="alternative"
            task="refresh"
            label={<Trans>Refresh devices</Trans>}
            run={refresh}
            dataSet={{ testid: `${Handles.accountDevices}-refresh` }}
          />
        </>
      )}
    </Show>
  );
}

function AccountDevicesList(props: DeviceListProps): JSX.Element {
  const { t } = useLingui();
  return (
    <Section purpose="directory">
      <AccountSyncErrorNotice failed={props.account.syncFailed}>
        <DeviceListCheck refresh={props.refresh} heading={props.heading} />
      </AccountSyncErrorNotice>
      <Collection
        scope="topic"
        title={
          <Phrase
            purpose="citation"
            id={props.heading.id}
            testId={Handles.accountDevicesCount}
          >
            <Plural
              value={props.account.devices.length}
              one="# device"
              other="# devices"
            />
          </Phrase>
        }
        summary={
          props.account.syncFailed ? (
            <Trans>Saved on this device</Trans>
          ) : (
            <Trans>Signed in to your account</Trans>
          )
        }
      >
        <For each={props.account.devices} keyed={(device) => device.id}>
          {(device) => (
            <AccountDeviceMenuRow
              device={device()}
              onOpenDevice={props.account.onOpenDevice}
            />
          )}
        </For>
      </Collection>
      <UnrecognisedDeviceRemedy
        onSignOutEverywhere={props.account.onSignOutEverywhere}
      />
      <CollectionContext>
        <Transfer
          purpose="identifier"
          label={<Trans>Account ID</Trans>}
          value={props.account.accountId}
          copy={(text) => props.account.copy(text)}
          explanation={t`Support may ask for this. Tap to copy.`}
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

function DevicesPlaceholder(props: DeviceListProps): JSX.Element {
  const { t } = useLingui();
  return (
    <Show
      when={props.account.status !== 'signedOut'}
      fallback={<DevicesSignInPrompt onSignIn={props.account.onSignIn} />}
    >
      <Empty
        scope="page"
        read={{ pending: props.account.status === 'loading' }}
        subject="device"
        title={
          props.account.syncFailed ? (
            <Trans>Couldn't update the device list</Trans>
          ) : (
            <Phrase purpose="citation" id={props.heading.id}>
              <Trans>No devices to show yet</Trans>
            </Phrase>
          )
        }
        body={
          props.account.syncFailed ? (
            props.refresh ? (
              <Trans>No saved devices to show. Try refreshing the list.</Trans>
            ) : (
              <Trans>
                No saved devices to show. We'll check again when you reconnect.
              </Trans>
            )
          ) : (
            <Trans>
              This list fills in once this device has finished syncing.
            </Trans>
          )
        }
        action={
          props.account.syncFailed && props.refresh
            ? { label: t`Refresh devices`, onClick: props.refresh }
            : undefined
        }
      />
    </Show>
  );
}

/**
 * `/more/account/devices`, presentational: every device signed in to the
 * account and what to do about one that is not recognised, or why none are
 * listed (signed out, loading, none yet).
 * `AccountDevicesScreen` reads the devices from sync.
 */
export function AccountDevicesScreenView(
  props: AccountDevicesScreenViewProps
): JSX.Element {
  const heading = useAccountRefreshHeading(
    () => props.status === 'ready' && !props.syncFailed,
    () => props.accountId
  );
  const refresh = () => {
    heading.request();
    props.onRefresh?.();
  };
  return (
    <Page purpose="settings" route="account-devices" trail={DEVICES_TRAIL()}>
      <Show
        when={props.status === 'ready' && props.devices.length > 0}
        fallback={
          <DevicesPlaceholder
            account={props}
            heading={heading}
            refresh={props.onRefresh && refresh}
          />
        }
      >
        <AccountDevicesList
          account={props}
          heading={heading}
          refresh={props.onRefresh && refresh}
        />
      </Show>
      <SignOutEverywhereConfirm
        confirming={props.signingOutEverywhere}
        onClose={props.onCancelSignOutEverywhere}
        onConfirm={props.onConfirmSignOutEverywhere}
      />
    </Page>
  );
}
