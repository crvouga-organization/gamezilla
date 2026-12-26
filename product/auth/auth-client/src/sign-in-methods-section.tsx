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
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Credential } from '@platform/ui-semantic-client/semantic-field';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';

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
        <For each={OAUTH_PROVIDER_IDS.slice(1)}>
          {() => (
            <Entry behavior="read" title={'\u00a0'} description={'\u00a0'} />
          )}
        </For>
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
