import { Trans } from '@platform/lingui-solid-client/macro';
import { Directory } from '@platform/ui-semantic-client/semantic-page';
import { Loading } from '@platform/ui-semantic-client/semantic-state';

import type { JSX } from '@solidjs/web';

type AccountRouteLoadingProps = {
  readonly screenId: string;
  readonly leafName?: JSX.Element;
  readonly caption: JSX.Element;
};

function AccountRouteLoading(props: AccountRouteLoadingProps): JSX.Element {
  const trail = () => {
    const root = [
      { name: <Trans>Profile</Trans>, href: '/profile' as const },
      { name: <Trans>Settings</Trans>, href: '/more' as const },
    ];
    const leafName = props.leafName;
    return leafName === undefined
      ? [...root, { name: <Trans>Account</Trans> }]
      : [
          ...root,
          { name: <Trans>Account</Trans>, href: '/more/account' as const },
          { name: leafName },
        ];
  };
  return (
    <Directory route={props.screenId} trail={trail()}>
      <Loading scope="page" awaiting="list" caption={props.caption} />
    </Directory>
  );
}

/**
 * What an account screen shows while its code is still arriving: the header
 * and breadcrumb trail the loaded screen has, so a slow or stalled download
 * never strands the person without a way back. Without it the wait is the
 * full-screen boot loader, which carries no navigation.
 */
export function AccountLoading(): JSX.Element {
  return (
    <AccountRouteLoading
      screenId="account"
      caption={<Trans>Loading your account…</Trans>}
    />
  );
}

export function AccountDevicesLoading(): JSX.Element {
  return (
    <AccountRouteLoading
      screenId="account-devices"
      leafName={<Trans>Devices</Trans>}
      caption={<Trans>Loading your devices…</Trans>}
    />
  );
}

export function AccountDeviceLoading(): JSX.Element {
  return (
    <AccountRouteLoading
      screenId="account-device-detail"
      leafName={<Trans>Device</Trans>}
      caption={<Trans>Loading device…</Trans>}
    />
  );
}

export function AccountProvidersLoading(): JSX.Element {
  return (
    <AccountRouteLoading
      screenId="account-providers"
      leafName={<Trans>Sign-in providers</Trans>}
      caption={<Trans>Loading your sign-in methods…</Trans>}
    />
  );
}
