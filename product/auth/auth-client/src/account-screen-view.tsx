import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import type {
  OauthProviderId,
  SignInMethodId,
} from '@platform/sign-in-shared/sign-in-method';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import {
  Page,
  type ScreenRefreshHandler,
} from '@platform/ui-semantic-client/semantic-page';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { AccountSignInAction, SignOutRow } from './account-actions-row';
import { AccountSyncErrorNotice } from './account-sync-error-notice';
import type { SignInMethodsView } from './sign-in-methods-section';
import { SignInMethodsSection } from './sign-in-methods-section';
import {
  SignOutEverywhereConfirm,
  SignOutEverywhereRow,
} from './sign-out-everywhere';

export type AccountScreenViewProps = {
  /** A provider session is on this device; a guest sees only sign-in. */
  readonly signedIn: boolean;
  /** Profile identity block (avatar + username + email). */
  readonly identity?: JSX.Element | undefined;
  readonly canExportData: boolean;
  readonly canDeleteAccount: boolean;
  /** Sign-in methods, shown while signed in. */
  readonly methods: SignInMethodsView;
  /** The sign-in method whose removal is being confirmed. */
  readonly removingMethod: SignInMethodId | null;
  /** The sign-out-everywhere confirmation is open. */
  readonly signingOutEverywhere: boolean;
  readonly onOpenDevices: () => void;
  readonly onOpenPrivacy: () => void;
  /** Opens what deletion removes, where it is confirmed. */
  readonly onOpenDeletion: () => void;
  readonly onSignIn: () => void;
  readonly onSignOut: () => void;
  /** Connects a provider; rejects when it could not. */
  readonly onConnectMethod: (provider: OauthProviderId) => Promise<void>;
  /** Puts a passkey on the account; rejects when it could not. */
  readonly onConnectPasskey: () => Promise<void>;
  /** Replaces the recovery code; rejects when it could not. */
  readonly onRenewRecoveryCode: () => Promise<void>;
  readonly onRemoveMethod: (method: SignInMethodId) => void;
  readonly onCancelRemoveMethod: () => void;
  /** Removes `removingMethod`; rejects when it could not. */
  readonly onConfirmRemoveMethod: () => Promise<void>;
  readonly onSignOutEverywhere: () => void;
  readonly onCancelSignOutEverywhere: () => void;
  /** Ends every session; rejects when it could not. */
  readonly onConfirmSignOutEverywhere: () => Promise<void>;
  readonly onRefresh?: ScreenRefreshHandler | undefined;
};

function AccountDangerZone(props: {
  readonly onOpenDeletion: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Collection
      scope="topic"
      title={<Trans>Danger zone</Trans>}
      summary={<Trans>Removes your account for good; you confirm first</Trans>}
    >
      <Entry
        behavior="visit"
        title={t`Delete account`}
        topic="deleteAccount"
        consequence="destructive"
        href="/profile/privacy"
        navigate={props.onOpenDeletion}
        dataSet={{ testid: 'account-delete' }}
      />
    </Collection>
  );
}

type AccountSecurityProps = Pick<
  AccountScreenViewProps,
  'signedIn' | 'onOpenDevices' | 'onSignOut' | 'onSignOutEverywhere'
>;

function AccountSecuritySection(props: AccountSecurityProps): JSX.Element {
  const { t } = useLingui();
  return (
    <Collection
      scope="topic"
      title={<Trans>Security</Trans>}
      summary={<Trans>Your devices and signing out</Trans>}
    >
      <Show
        when={props.signedIn}
        fallback={
          <Entry
            behavior="open"
            title={t`Devices`}
            description={t`Sign in to see where your account is signed in`}
            topic="devices"
            run={props.onOpenDevices}
            dataSet={{ testid: Handles.accountDevices }}
          />
        }
      >
        <Entry
          behavior="visit"
          title={t`Devices`}
          description={t`Where this account is signed in`}
          topic="devices"
          href="/more/account/devices"
          navigate={props.onOpenDevices}
          dataSet={{ testid: Handles.accountDevices }}
        />
        <SignOutRow onOpen={props.onSignOut} />
        <SignOutEverywhereRow onOpen={props.onSignOutEverywhere} />
      </Show>
    </Collection>
  );
}

type AccountSignedInProps = Pick<
  AccountScreenViewProps,
  | 'onOpenDevices'
  | 'onSignOut'
  | 'onSignOutEverywhere'
  | 'canExportData'
  | 'canDeleteAccount'
  | 'methods'
  | 'removingMethod'
  | 'onOpenPrivacy'
  | 'onOpenDeletion'
  | 'onConnectMethod'
  | 'onRemoveMethod'
  | 'onConnectPasskey'
  | 'onRenewRecoveryCode'
  | 'onCancelRemoveMethod'
  | 'onConfirmRemoveMethod'
>;

function AccountDataSection(props: {
  readonly onOpenPrivacy: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Collection
      scope="topic"
      title={<Trans>Your data</Trans>}
      summary={
        <Trans>A copy of your profile, friends, progress and preferences</Trans>
      }
    >
      <Entry
        behavior="visit"
        title={t`Export your data`}
        description={t`Download a personal-data export`}
        topic="exportData"
        href="/profile/privacy"
        navigate={props.onOpenPrivacy}
        dataSet={{ testid: 'account-privacy' }}
      />
    </Collection>
  );
}

function AccountSignedInSections(props: AccountSignedInProps): JSX.Element {
  return (
    <>
      <AccountSecuritySection
        signedIn
        onOpenDevices={props.onOpenDevices}
        onSignOut={props.onSignOut}
        onSignOutEverywhere={props.onSignOutEverywhere}
      />
      <SignInMethodsSection
        methods={props.methods}
        removing={props.removingMethod}
        onConnect={props.onConnectMethod}
        onRemove={props.onRemoveMethod}
        onConnectPasskey={props.onConnectPasskey}
        onRenewRecoveryCode={props.onRenewRecoveryCode}
        onCancelRemove={props.onCancelRemoveMethod}
        onConfirmRemove={props.onConfirmRemoveMethod}
      />
      <Show when={props.methods.status === 'ready'}>
        <Show when={props.canExportData}>
          <AccountDataSection onOpenPrivacy={props.onOpenPrivacy} />
        </Show>
        <Show when={props.canDeleteAccount}>
          <AccountDangerZone onOpenDeletion={props.onOpenDeletion} />
        </Show>
      </Show>
      <AccountSyncErrorNotice failed={props.methods.syncFailed}>
        <Trans>
          Couldn't reach the server yet, so your sign-in methods may be missing.
        </Trans>
      </AccountSyncErrorNotice>
    </>
  );
}

function AccountGuestSections(
  props: Pick<AccountScreenViewProps, 'onSignIn' | 'onOpenDevices'>
): JSX.Element {
  return (
    <>
      <AccountSignInAction onSignIn={props.onSignIn} />
      <AccountSecuritySection
        signedIn={false}
        onOpenDevices={props.onOpenDevices}
        onSignOut={() => undefined}
        onSignOutEverywhere={() => undefined}
      />
    </>
  );
}

/**
 * `/more/account`, presentational. Signed in, top to bottom: security
 * (devices, Sign out for this device, Sign out of all devices), how you sign
 * in (which also says who you are), the data export entry, and Delete account
 * alone at the foot. Security leads because how many sign-in methods there
 * are is only known once the server config syncs, so the block that changes
 * height as it arrives must have nothing below it that could be pushed. Each sign-out spells out its scope and asks first. A guest
 * sees what signing in keeps, Sign in, and the devices entry (which asks
 * them to sign in). `AccountScreen` wires it to the session and auth port.
 */
export function AccountScreenView(props: AccountScreenViewProps): JSX.Element {
  return (
    <Page
      purpose="settings"
      route="account"
      onRefresh={props.onRefresh}
      trail={[
        { name: <Trans>Profile</Trans>, href: '/profile' },
        { name: <Trans>Settings</Trans>, href: '/more' },
        { name: <Trans>Account</Trans> },
      ]}
    >
      {props.identity}
      <Show
        when={props.signedIn}
        fallback={
          <AccountGuestSections
            onSignIn={props.onSignIn}
            onOpenDevices={props.onOpenDevices}
          />
        }
      >
        <AccountSignedInSections
          canExportData={props.canExportData}
          canDeleteAccount={props.canDeleteAccount}
          methods={props.methods}
          removingMethod={props.removingMethod}
          onOpenDevices={props.onOpenDevices}
          onSignOut={props.onSignOut}
          onSignOutEverywhere={props.onSignOutEverywhere}
          onOpenPrivacy={props.onOpenPrivacy}
          onOpenDeletion={props.onOpenDeletion}
          onConnectMethod={props.onConnectMethod}
          onRemoveMethod={props.onRemoveMethod}
          onConnectPasskey={props.onConnectPasskey}
          onRenewRecoveryCode={props.onRenewRecoveryCode}
          onCancelRemoveMethod={props.onCancelRemoveMethod}
          onConfirmRemoveMethod={props.onConfirmRemoveMethod}
        />
        <SignOutEverywhereConfirm
          confirming={props.signingOutEverywhere}
          onClose={props.onCancelSignOutEverywhere}
          onConfirm={props.onConfirmSignOutEverywhere}
        />
      </Show>
    </Page>
  );
}
