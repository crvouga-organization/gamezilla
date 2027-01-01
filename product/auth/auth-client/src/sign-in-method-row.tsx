import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import type { OauthProviderId } from '@platform/sign-in-shared/sign-in-method';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Credential } from '@platform/ui-semantic-client/semantic-field';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

import { providerName } from './auth-flow-messages';
import type { LinkedIdentity } from './use-linked-identities';

export function AddressCaption(props: {
  readonly identity: LinkedIdentity;
}): JSX.Element {
  return (
    <Show
      when={props.identity.isPrivateEmail && !props.identity.emailForwarding}
      fallback={
        <Narrative purpose="name">
          <Show
            when={props.identity.isPrivateEmail}
            fallback={<>{props.identity.email ?? ''}</>}
          >
            <Trans>Hidden email ({props.identity.email ?? ''})</Trans>
          </Show>
        </Narrative>
      }
    >
      <Trans>Hidden email · forwarding is off</Trans>
    </Show>
  );
}

export function SignInMethodRow(props: {
  readonly provider: OauthProviderId;
  readonly identity: LinkedIdentity | null;
  /** False for the account's only method: it cannot be removed. */
  readonly removable: boolean;
  readonly onRemove: (provider: OauthProviderId) => void;
  /** Connects the provider; rejects when it could not. */
  readonly onConnect: (provider: OauthProviderId) => Promise<void>;
}): JSX.Element {
  const { i18n } = useLingui();
  const unlink = () => Handles.accountUnlinkProvider(props.provider);
  return (
    <Credential
      method={props.provider}
      name={providerName(i18n(), props.provider)}
      testId={Handles.accountSignInMethod(props.provider)}
      address={
        <Show when={props.identity}>
          {(linked) => <AddressCaption identity={linked()} />}
        </Show>
      }
      change={
        props.identity === null
          ? {
              state: 'available',
              connect: () => props.onConnect(props.provider),
              testId: Handles.accountLinkProvider(props.provider),
            }
          : props.removable
            ? {
                state: 'removable',
                remove: () => props.onRemove(props.provider),
                testId: unlink(),
              }
            : { state: 'required', testId: unlink() }
      }
    />
  );
}
