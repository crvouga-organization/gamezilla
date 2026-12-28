import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Heading,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import { Field } from '@platform/ui-semantic-client/semantic-field';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';
import { createSignal, Match, Show, Switch } from 'solid-js';
import {
  addressLooksValid,
  type EmailSignInForm as EmailSignInFormState,
} from './use-email-sign-in';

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
  const [checked, setChecked] = createSignal(false);
  const valid = () => addressLooksValid(props.form.address());
  const submit = () => {
    setChecked(true);
    if (valid()) void props.form.request.run();
  };
  return (
    <>
      <Narrative purpose="explanation">
        <Trans>
          We'll email you a link that signs you in. There is no password to
          remember.
        </Trans>
      </Narrative>
      <Field
        meaning="email"
        label={t`Email address`}
        placeholder={t`you@example.com`}
        value={props.form.address()}
        onEdit={(next) => {
          if (props.form.request.phase() === 'error')
            props.form.request.reset();
          props.form.setAddress(next);
        }}
        initial="step"
        disabled={props.form.request.phase() === 'loading'}
        error={
          checked() && !valid() ? t`Enter a valid email address.` : undefined
        }
        onLeave={() => setChecked(props.form.address().length > 0)}
        onSubmit={submit}
        dataSet={{ testid: Handles.authEmailAddress, sensitive: 'true' }}
      />
      <Show when={props.form.request.failureMessage()}>
        {(failure) => (
          <Narrative purpose="annotation" meaning="failure" update="urgent">
            {failure()}
          </Narrative>
        )}
      </Show>
      <Action
        purpose="primary"
        operation={props.form.request}
        dataSet={{ testid: Handles.authEmailRequestLink }}
      />
    </>
  );
}

function EmailLinkStep(props: { form: EmailSignInFormState }): JSX.Element {
  const { t } = useLingui();
  const address = () => props.form.address().trim();
  return (
    <>
      <Heading purpose="section">
        <Show
          when={props.form.resend.failureMessage()}
          fallback={<Trans>Check your email</Trans>}
        >
          <Trans>Couldn't send a new link to {address()}</Trans>
        </Show>
      </Heading>
      <Show when={!props.form.resend.failureMessage()}>
        <Narrative purpose="explanation">
          <Trans>
            If {address()} can sign in here, a sign-in link is on its way.
          </Trans>
        </Narrative>
      </Show>
      <Field
        meaning="link"
        label={t`Sign-in link`}
        help={t`Copy the link from the email and paste it here. It works once and stops working 10 minutes after you asked for it.`}
        value={props.form.link()}
        onEdit={props.form.setLink}
        onSubmit={props.form.signIn}
        initial="step"
        dataSet={{ testid: Handles.authEmailLink, sensitive: 'true' }}
      />
      <Action
        purpose="primary"
        label={t`Sign in`}
        disabled={!props.form.linkPresent()}
        run={props.form.signIn}
        dataSet={{ testid: Handles.authEmailSignIn }}
      />
      <EmailLinkRecovery form={props.form} />
    </>
  );
}

function EmailLinkRecovery(props: { form: EmailSignInFormState }): JSX.Element {
  const { t } = useLingui();
  return (
    <Section purpose="unit">
      <Show
        when={props.form.resend.failureMessage()}
        fallback={
          <Narrative purpose="annotation" update="event">
            <Show
              when={props.form.resent()}
              fallback={<Trans>No email after a minute? Check spam, or:</Trans>}
            >
              <Trans>New link sent</Trans>
            </Show>
          </Narrative>
        }
      >
        {(failure) => (
          <Narrative purpose="annotation" meaning="failure" update="urgent">
            {failure()}
          </Narrative>
        )}
      </Show>
      <Action
        purpose="support"
        operation={props.form.resend}
        dataSet={{ testid: Handles.authEmailResendLink }}
      />
      <Action
        purpose="support"
        label={t`Use a different email address`}
        run={props.form.changeAddress}
        dataSet={{ testid: Handles.authEmailChangeAddress }}
      />
    </Section>
  );
}
