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
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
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
  /** Connects a provider; rejects when it could not. */
  readonly onConnect: (provider: OauthProviderId) => Promise<void>;
  readonly onRemove: (method: SignInMethodId) => void;
  readonly onCancelRemove: () => void;
  /** Removes `removing`; rejects when it could not. */
  readonly onConfirmRemove: () => Promise<void>;
};

export function SignInMethodsSection(
  props: SignInMethodsSectionProps
): JSX.Element {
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
        <MethodsReady
          methods={props.methods}
          onConnect={props.onConnect}
          onRemove={props.onRemove}
        />
      </Show>
      <UnlinkMethodModal
        provider={props.removing}
        onClose={props.onCancelRemove}
        onConfirm={props.onConfirmRemove}
      />
    </Section>
  );
}

function MethodsReady(
  props: Pick<SignInMethodsSectionProps, 'methods' | 'onConnect' | 'onRemove'>
): JSX.Element {
  const identities = () => props.methods.identities;
  const removable = () => identities().length > 1;
  const linked = (method: SignInMethodId) =>
    identities().find((row) => row.provider === method) ?? null;
  const nothingKnown = () =>
    identities().length === 0 && props.methods.providers.length === 0;
  return (
    <Show
      when={!nothingKnown()}
      fallback={
        <Collection
          scope="topic"
          title={<Trans>Sign-in methods</Trans>}
          summary={<Trans>How you sign in</Trans>}
        >
          <Entry
            behavior="read"
            title={<Trans>No sign-in methods to show yet</Trans>}
            description={
              <Trans>They appear once this device has synced.</Trans>
            }
          />
        </Collection>
      }
    >
      <Collection
        scope="topic"
        title={<Trans>Sign-in methods</Trans>}
        summary={<Trans>How you sign in</Trans>}
        requirement={<RemoveMethodFooter removable={removable()} />}
      >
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
    </Show>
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
      <For each={props.providers}>
        {(method) => (
          <Entry
            behavior="read"
            title={providerName(i18n(), method)}
            description={<Trans>Checking…</Trans>}
          />
        )}
      </For>
      <Show when={props.providers.length === 0}>
        <Entry
          behavior="read"
          title={<Trans>Loading your sign-in methods…</Trans>}
          description={<Trans>Checking…</Trans>}
        />
      </Show>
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
        <Narrative purpose="recordName">{props.identity.email ?? ''}</Narrative>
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
