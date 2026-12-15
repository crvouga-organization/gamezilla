import { Handles } from '@libs/test-ids-shared-ts/handles';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import {
  Heading,
  Narrative,
} from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Field } from '@pkgs/ui-semantic-client-ts/semantic-field';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';

import type { JSX } from '@solidjs/web';
import { Match, Switch } from 'solid-js';
import type { EmailSignInForm as EmailSignInFormState } from './use-email-sign-in';

/** The two faces of the emailed-link form: the address, then the link. */
export function EmailSignInForm(props: {
  form: EmailSignInFormState;
}): JSX.Element {
  return (
    <Section purpose="form">
      <Switch>
        <Match when={props.form.step() === 'address'}>
          <EmailAddressStep form={props.form} />
        </Match>
        <Match when={props.form.step() === 'link'}>
          <EmailLinkStep form={props.form} />
        </Match>
      </Switch>
    </Section>
  );
}

function EmailAddressStep(props: { form: EmailSignInFormState }): JSX.Element {
  const { t } = useLingui();
  return (
    <>
      <Field
        meaning="email"
        label={t`Email address`}
        value={props.form.address()}
        onEdit={props.form.setAddress}
        onSubmit={() => {
          void props.form.request.run();
        }}
        dataSet={{ testid: Handles.authEmailAddress }}
      />
      <Action
        operation={props.form.request}
        dataSet={{ testid: Handles.authEmailRequestLink }}
      />
    </>
  );
}

function EmailLinkStep(props: { form: EmailSignInFormState }): JSX.Element {
  const { t } = useLingui();
  const checkYourEmail = (): string => {
    const address = props.form.address().trim();
    return t`If ${address} can sign in here, a sign-in link is on its way. Paste it below.`;
  };
  return (
    <>
      <Heading purpose="section">
        <Trans>Check your email</Trans>
      </Heading>
      <Narrative purpose="explanation">{checkYourEmail()}</Narrative>
      <Field
        meaning="link"
        label={t`Sign-in link`}
        value={props.form.link()}
        onEdit={props.form.setLink}
        onSubmit={props.form.signIn}
        dataSet={{ testid: Handles.authEmailLink }}
      />
      <Action
        label={t`Sign in`}
        disabled={!props.form.linkPresent()}
        run={props.form.signIn}
        dataSet={{ testid: Handles.authEmailSignIn }}
      />
      <Action
        purpose="support"
        label={t`Use a different email address`}
        run={props.form.changeAddress}
        dataSet={{ testid: Handles.authEmailChangeAddress }}
      />
    </>
  );
}
