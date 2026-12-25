import { Handles } from '@libs/test-ids-shared-ts/handles';
import type { AuthLinkRequiredError } from '@pkgs/auth-root-client-ts/auth-link-required-error';
import type { OauthProviderId } from '@pkgs/auth-root-shared-ts/sign-in-method';
import { isOauthProviderId } from '@pkgs/auth-root-shared-ts/sign-in-method';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import {
  Heading,
  Narrative,
} from '@pkgs/ui-semantic-client-ts/semantic-content';
import { SignInMethods } from '@pkgs/ui-semantic-client-ts/semantic-field';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Prompt } from '@pkgs/ui-semantic-client-ts/semantic-surface';

import type { JSX } from '@solidjs/web';
import { providerName } from './auth-flow-messages';
import { useEmailSignIn } from './sign-in-capabilities-context';

export function SignInLinkRequiredContent(props: {
  readonly link: AuthLinkRequiredError;
  readonly onProve: (provider: OauthProviderId) => void;
  readonly onSeparate: () => void;
  readonly onClose: () => void;
  readonly onContinueWithEmail: () => void;
}): JSX.Element {
  const { i18n, t } = useLingui();
  const email = useEmailSignIn(() => props.onContinueWithEmail());
  const newProvider = () => providerName(i18n(), props.link.provider);
  return (
    <Prompt outcome="cancel" leave={props.onClose} label={t`Cancel`}>
      <Section purpose="form" testId={Handles.authLinkRequired}>
        <Heading purpose="topic">
          <Trans>Connect your accounts?</Trans>
        </Heading>
        <Narrative purpose="explanation">
          {t`An account already uses ${props.link.email}. Sign in to it to add ${newProvider()} as another way to sign in, or keep a separate account.`}
        </Narrative>
        <SignInMethods
          purpose="verify"
          email={props.link.providers.includes('email') ? email() : undefined}
          providers={props.link.providers.filter(isOauthProviderId)}
          onSelect={props.onProve}
          testId={Handles.authLinkWith}
        />

        <Action
          purpose="support"
          label={t`Keep a separate account`}
          run={() => props.onSeparate()}
          dataSet={{ testid: Handles.authLinkSeparate }}
        />
      </Section>
    </Prompt>
  );
}
