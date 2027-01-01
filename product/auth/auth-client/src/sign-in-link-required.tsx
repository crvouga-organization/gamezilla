import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import type { AuthLinkRequiredError } from '@platform/sign-in-client/auth-link-required-error';
import type { OauthProviderId } from '@platform/sign-in-shared/sign-in-method';
import { isOauthProviderId } from '@platform/sign-in-shared/sign-in-method';
import {
  Action,
  type Continuation,
} from '@platform/ui-semantic-client/semantic-action';
import {
  Heading,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import { SignInMethods } from '@platform/ui-semantic-client/semantic-field';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Prompt } from '@platform/ui-semantic-client/semantic-surface';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';
import { providerName } from './auth-flow-messages';
import { useEmailSignIn } from './sign-in-capabilities-context';

export function SignInLinkRequiredContent(props: {
  readonly link: AuthLinkRequiredError;
  readonly onProve: (provider: OauthProviderId) => void;
  readonly onSeparate: () => void;
  readonly onClose: () => void;
  readonly onContinueWithEmail: () => void;
  readonly continuation?: Continuation | undefined;
}): JSX.Element {
  const { i18n, t } = useLingui();
  const email = useEmailSignIn(
    () => props.onContinueWithEmail(),
    () => props.continuation
  );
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
