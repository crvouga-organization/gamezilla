import { Handles } from '@libs/test-ids-shared-ts/handles';
import type {
  OauthProviderId,
  SignInMethodId,
} from '@pkgs/auth-root-shared-ts/sign-in-method';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Credential } from '@pkgs/ui-semantic-client-ts/semantic-field';

import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';

import { AccountSyncErrorNotice } from './account-sync-error-notice';
import { providerName } from './auth-flow-messages';
import { SignInMethodRow } from './sign-in-method-row';
import { UnlinkMethodModal } from './unlink-method-modal';
import type { LinkedIdentity } from './use-linked-identities';

export type SignInMethodsView = {
  readonly status: 'loading' | 'ready';
  readonly syncFailed: boolean;
  readonly identities: readonly LinkedIdentity[];
  readonly providers: readonly OauthProviderId[];
};

export type SignInMethodsSectionProps = {
  readonly methods: SignInMethodsView;
  /** The method whose removal is being confirmed. */
  readonly removing: SignInMethodId | null;
  /** Connects a provider; rejects with the message its row shows. */
  readonly onConnect: (provider: OauthProviderId) => Promise<void>;
  readonly onRemove: (method: SignInMethodId) => void;
  readonly onCancelRemove: () => void;
  /** Removes `removing`; rejects with the message the dialog shows. */
  readonly onConfirmRemove: () => Promise<void>;
};

export function SignInMethodsSection(
  props: SignInMethodsSectionProps
): JSX.Element {
  const identities = () => props.methods.identities;
  const removable = () => identities().length > 1;
  return (
    <Section purpose="form" testId={Handles.accountSignInMethods}>
      <AccountSyncErrorNotice failed={props.methods.syncFailed}>
        <Trans>
          Couldn't reach the server yet, so your sign-in methods may be missing.
        </Trans>
      </AccountSyncErrorNotice>
      <Show
        when={props.methods.status === 'ready'}
        fallback={<MethodsArriving providers={props.methods.providers} />}
      >
        <Collection
          scope="topic"
          title={<Trans>Sign-in methods</Trans>}
          summary={<Trans>How you sign in</Trans>}
          requirement={<RemoveMethodFooter removable={removable()} />}
        >
          <EmailMethodRow
            identity={
              identities().find((row) => row.provider === 'email') ?? null
            }
            removable={removable()}
            onRemove={() => props.onRemove('email')}
          />
          <For each={props.methods.providers}>
            {(provider) => (
              <SignInMethodRow
                provider={provider}
                identity={
                  identities().find((row) => row.provider === provider) ?? null
                }
                removable={removable()}
                onRemove={props.onRemove}
                onConnect={props.onConnect}
              />
            )}
          </For>
        </Collection>
      </Show>
      <UnlinkMethodModal
        provider={props.removing}
        onClose={props.onCancelRemove}
        onConfirm={props.onConfirmRemove}
      />
    </Section>
  );
}

function MethodsArriving(props: {
  readonly providers: readonly OauthProviderId[];
}): JSX.Element {
  const { i18n } = useLingui();
  return (
    <Collection
      scope="topic"
      title={<Trans>Sign-in methods</Trans>}
      summary={<Trans>How you sign in</Trans>}
      requirement={<RemoveMethodFooter removable={false} />}
    >
      <For each={['email' as const, ...props.providers]}>
        {(method) => (
          <Entry
            behavior="read"
            title={providerName(i18n(), method)}
            description={<Trans>Loading sign-in methods…</Trans>}
          />
        )}
      </For>
    </Collection>
  );
}

function RemoveMethodFooter(props: {
  readonly removable: boolean;
}): JSX.Element {
  return (
    <Show
      when={props.removable}
      fallback={
        <Trans>
          Your account needs at least one way to sign in. Connect another before
          removing this one.
        </Trans>
      }
    >
      <Trans>
        Removing a method stops it signing in to this account. You can connect
        it again later.
      </Trans>
    </Show>
  );
}

function EmailMethodRow(props: {
  readonly identity: LinkedIdentity | null;
  readonly removable: boolean;
  readonly onRemove: () => void;
}): JSX.Element {
  const { i18n, t } = useLingui();
  const id = Handles.accountUnlinkProvider('email');
  return (
    <Credential
      method="email"
      name={providerName(i18n(), 'email')}
      address={props.identity?.email ?? t`Not connected`}
      testId={Handles.accountSignInMethod('email')}
      change={
        !props.identity
          ? { state: 'unavailable' }
          : props.removable
            ? { state: 'removable', remove: () => props.onRemove(), testId: id }
            : { state: 'required', testId: id }
      }
    />
  );
}
