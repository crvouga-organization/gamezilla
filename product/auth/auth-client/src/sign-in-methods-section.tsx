import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  OAUTH_PROVIDER_IDS,
  type OauthProviderId,
  type SignInMethodId,
} from '@platform/sign-in-shared/sign-in-method';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import {
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import { Credential } from '@platform/ui-semantic-client/semantic-field';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Loading } from '@platform/ui-semantic-client/semantic-state';
import {
  PasskeyMethodRow,
  RecoveryCodeRow,
} from '@product/auth-passkey-client/passkey-method-row';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import { useAccountRefreshHeading } from './account-refresh-heading';
import { providerName } from './auth-flow-messages';
import { MethodsToCheck, useMethodConnection } from './sign-in-method-check';
import { SignInMethodRow } from './sign-in-method-row';
import { UnlinkMethodModal } from './unlink-method-modal';
import type { LinkedIdentity } from './use-linked-identities';

export type SignInMethodsView = {
  readonly status: 'loading' | 'ready';
  readonly syncFailed: boolean;
  readonly identities: readonly LinkedIdentity[];
  readonly providers: readonly OauthProviderId[];
  readonly passkeysOffered: boolean;
};

export type SignInMethodsSectionProps = {
  readonly methods: SignInMethodsView;
  /** The method whose removal is being confirmed. */
  readonly removing: SignInMethodId | null;
  /** Connects a provider; rejects when it could not. */
  readonly onConnect: (provider: OauthProviderId) => Promise<void>;
  readonly onRefresh: () => Promise<void>;
  /** Puts a passkey on the account; rejects when it could not. */
  readonly onConnectPasskey: () => Promise<void>;
  /** Replaces the recovery code; rejects when it could not. */
  readonly onRenewRecoveryCode: () => Promise<void>;
  readonly onRemove: (method: SignInMethodId) => void;
  readonly onCancelRemove: () => void;
  /** Removes `removing`; rejects when it could not. */
  readonly onConfirmRemove: () => Promise<void>;
};

function useMethodChecks(props: SignInMethodsSectionProps) {
  const connection = useMethodConnection();
  const uncertain = () =>
    props.methods.syncFailed || connection.conflict() !== null;
  const heading = useAccountRefreshHeading(
    () => props.methods.status === 'ready' && !uncertain()
  );
  const refresh = async () => {
    heading.request();
    try {
      await connection.refresh(props.onRefresh);
    } catch (error) {
      heading.cancel();
      throw error;
    }
  };
  return { connection, uncertain, heading, refresh };
}

export function SignInMethodsSection(
  props: SignInMethodsSectionProps
): JSX.Element {
  const { connection, uncertain, heading, refresh } = useMethodChecks(props);
  return (
    <Section purpose="form" testId={Handles.accountSignInMethods}>
      <Show
        when={props.methods.status === 'ready'}
        fallback={
          <MethodsArriving
            providers={props.methods.providers}
            passkeysOffered={props.methods.passkeysOffered}
          />
        }
      >
        <Show
          when={!uncertain()}
          fallback={
            <MethodsToCheck
              identities={props.methods.identities}
              conflict={connection.conflict()}
              onRefresh={refresh}
            />
          }
        >
          <MethodsReady
            headingId={heading.id}
            methods={props.methods}
            onConnect={(provider) =>
              connection.attempt(provider, props.onConnect)
            }
            onRemove={props.onRemove}
            onConnectPasskey={() =>
              connection.attempt('passkey', props.onConnectPasskey)
            }
            onRenewRecoveryCode={props.onRenewRecoveryCode}
          />
        </Show>
      </Show>
      <UnlinkMethodModal
        provider={
          uncertain() || props.methods.status === 'loading'
            ? null
            : props.removing
        }
        onClose={props.onCancelRemove}
        onConfirm={props.onConfirmRemove}
      />
    </Section>
  );
}

function PasskeyRows(props: {
  readonly offered: boolean;
  readonly linked: boolean;
  readonly removable: boolean;
  readonly onConnect: () => Promise<void>;
  readonly onRemove: () => void;
  readonly onRenewRecoveryCode: () => Promise<void>;
}): JSX.Element {
  const { i18n } = useLingui();
  return (
    <>
      <Show when={props.offered || props.linked}>
        <PasskeyMethodRow
          name={providerName(i18n(), 'passkey')}
          linked={props.linked}
          removable={props.removable}
          onConnect={props.onConnect}
          onRemove={props.onRemove}
        />
      </Show>
      <Show when={props.offered && props.linked}>
        <RecoveryCodeRow onRenew={props.onRenewRecoveryCode} />
      </Show>
    </>
  );
}

function NoMethodsYet(): JSX.Element {
  return (
    <Entry
      behavior="read"
      title={<Trans>No sign-in methods to show yet</Trans>}
      description={<Trans>They appear once this device has synced.</Trans>}
    />
  );
}

type MethodsReadyProps = Pick<
  SignInMethodsSectionProps,
  | 'methods'
  | 'onConnect'
  | 'onRemove'
  | 'onConnectPasskey'
  | 'onRenewRecoveryCode'
> & { readonly headingId: string };

function MethodsReady(props: MethodsReadyProps): JSX.Element {
  const identities = () => props.methods.identities;
  const removable = () => identities().length > 1;
  const linked = (method: SignInMethodId) =>
    identities().find((row) => row.provider === method) ?? null;
  const nothingKnown = () =>
    identities().length === 0 &&
    props.methods.providers.length === 0 &&
    !props.methods.passkeysOffered;
  return (
    <Collection
      scope="topic"
      title={
        <Phrase purpose="citation" id={props.headingId}>
          <Trans>Sign-in methods</Trans>
        </Phrase>
      }
      summary={<Trans>How you sign in</Trans>}
      requirement={<RemoveMethodFooter count={identities().length} />}
    >
      <Show when={nothingKnown()}>
        <NoMethodsYet />
      </Show>
      <PasskeyRows
        offered={props.methods.passkeysOffered}
        linked={linked('passkey') !== null}
        removable={removable()}
        onConnect={props.onConnectPasskey}
        onRemove={() => props.onRemove('passkey')}
        onRenewRecoveryCode={props.onRenewRecoveryCode}
      />
      <Show when={linked('email')}>
        {(email) => (
          <EmailMethodRow
            identity={email()}
            removable={removable()}
            onRemove={() => props.onRemove('email')}
          />
        )}
      </Show>
      <For each={props.methods.providers}>
        {(provider) => (
          <SignInMethodRow
            provider={provider}
            identity={linked(provider)}
            removable={removable()}
            onRemove={props.onRemove}
            onConnect={props.onConnect}
          />
        )}
      </For>
    </Collection>
  );
}

function MethodsArriving(props: {
  readonly passkeysOffered: boolean;
  readonly providers: readonly OauthProviderId[];
}): JSX.Element {
  const providers = () =>
    props.providers.length === 0 ? OAUTH_PROVIDER_IDS : props.providers;
  return (
    <Collection
      scope="directory"
      title={<Trans>Sign-in methods</Trans>}
      help={<Loading scope="sync" announcedByParent />}
      summary={
        <Phrase purpose="citation" update="event">
          <Trans>Checking sign-in methods…</Trans>
        </Phrase>
      }
    >
      <Collection scope="sequence" withheld>
        <Show when={props.passkeysOffered}>
          <Entry behavior="read" title={'\u00a0'} description={'\u00a0'} />
        </Show>
        <For each={providers()}>
          {() => (
            <Entry behavior="read" title={'\u00a0'} description={'\u00a0'} />
          )}
        </For>
      </Collection>
    </Collection>
  );
}

function RemoveMethodFooter(props: { readonly count: number }): JSX.Element {
  return (
    <Show when={props.count > 0}>
      <Show
        when={props.count > 1}
        fallback={
          <Trans>
            Your account needs at least one way to sign in. Connect another
            before removing this one.
          </Trans>
        }
      >
        <Trans>
          Removing a method stops it signing in to this account. You can connect
          it again later.
        </Trans>
      </Show>
    </Show>
  );
}

function EmailMethodRow(props: {
  readonly identity: LinkedIdentity;
  readonly removable: boolean;
  readonly onRemove: () => void;
}): JSX.Element {
  const { i18n } = useLingui();
  const id = Handles.accountUnlinkProvider('email');
  return (
    <Credential
      method="email"
      name={providerName(i18n(), 'email')}
      address={
        <Narrative purpose="name">{props.identity.email ?? ''}</Narrative>
      }
      testId={Handles.accountSignInMethod('email')}
      change={
        props.removable
          ? { state: 'removable', remove: () => props.onRemove(), testId: id }
          : { state: 'required', testId: id }
      }
    />
  );
}
