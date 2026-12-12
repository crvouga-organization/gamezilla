import { Handles } from '@libs/test-ids-shared-ts/handles';
import type { AuthLinkRequiredError } from '@pkgs/auth-root-client-ts/auth-link-required-error';
import type { OauthProviderId } from '@pkgs/auth-root-shared-ts/sign-in-method';
import { isOauthProviderId } from '@pkgs/auth-root-shared-ts/sign-in-method';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import {
  ModalBody,
  ModalButton,
  ModalFooter,
} from '@pkgs/ui-root-client-ts/modal-parts';
import { Action } from '@pkgs/ui-root-client-ts/semantic-action';
import { Heading, Narrative } from '@pkgs/ui-root-client-ts/semantic-content';
import { SocialSignInButton } from '@pkgs/ui-root-client-ts/social-sign-in-button';
import { StackVertical } from '@pkgs/ui-root-client-ts/stack';

import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import { providerName } from './auth-flow-messages';
import { ContinueWithEmailButton } from './continue-with-email-button';

export function SignInLinkRequiredContent(props: {
  readonly link: AuthLinkRequiredError;
  readonly onProve: (provider: OauthProviderId) => void;
  readonly onSeparate: () => void;
  readonly onClose: () => void;
  readonly onContinueWithEmail: () => void;
}): JSX.Element {
  const { i18n, t } = useLingui();
  const newProvider = () => providerName(i18n(), props.link.provider);
  return (
    <>
      <ModalBody>
        <StackVertical gap="md" testId={Handles.authLinkRequired}>
          <Heading purpose="stage">
            <Trans>Connect your accounts?</Trans>
          </Heading>
          <Narrative purpose="explanation">
            {t`An account already uses ${props.link.email}. Sign in to it to add ${newProvider()} as another way to sign in, or keep a separate account.`}
          </Narrative>
          <Show when={props.link.providers.includes('email')}>
            <ContinueWithEmailButton onClick={props.onContinueWithEmail} />
          </Show>
          <For each={props.link.providers.filter(isOauthProviderId)}>
            {(provider) => (
              <SocialSignInButton
                provider={provider}
                action="continue"
                onClick={() => props.onProve(provider)}
                dataSet={{ testid: Handles.authLinkWith(provider) }}
              />
            )}
          </For>
          <Action
            purpose="support"
            label={t`Keep a separate account`}
            run={() => props.onSeparate()}
            dataSet={{ testid: Handles.authLinkSeparate }}
          />
        </StackVertical>
      </ModalBody>
      <ModalFooter>
        <ModalButton
          label={t`Cancel`}
          variant="cancel"
          onClick={props.onClose}
        />
      </ModalFooter>
    </>
  );
}
