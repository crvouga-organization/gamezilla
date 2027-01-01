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
import { createSignal, Show } from 'solid-js';
import {
  addressLooksValid,
  type EmailSignInForm as EmailSignInFormState,
  useEmailLinkRequest,
} from './use-email-sign-in';

/** The two faces of the emailed-link form: the address, then the link. */
export function EmailSignInForm(props: {
  form: EmailSignInFormState;
}): JSX.Element {
  return (
    <Section purpose="form">
      <Show
        when={props.form.step() === 'address'}
        fallback={<EmailLinkStep form={props.form} />}
      >
        <EmailAddressStep form={props.form} />
      </Show>
    </Section>
  );
}

function EmailAddressStep(props: { form: EmailSignInFormState }): JSX.Element {
  const { t } = useLingui();
  const request = useEmailLinkRequest(() => props.form, 'request');
  const [checked, setChecked] = createSignal(false);
  const valid = () => addressLooksValid(props.form.address());
  const submit = () => {
    setChecked(true);
    request.submit();
  };
  return (
    <>
      <Narrative purpose="explanation">
        <Trans>Get a one-time sign-in link by email. No password needed.</Trans>
      </Narrative>
      <Field
        meaning="email"
        label={t`Email address`}
        placeholder={t`you@example.com`}
        value={props.form.address()}
        onEdit={(next) => {
          if (request.operation.phase() === 'error') request.operation.reset();
          props.form.setAddress(next);
        }}
        initial="step"
        disabled={request.operation.phase() === 'loading'}
        error={
          checked() && !valid() ? t`Enter a valid email address.` : undefined
        }
        onLeave={() => setChecked(props.form.address().length > 0)}
        onSubmit={submit}
        dataSet={{ testid: Handles.authEmailAddress, sensitive: 'true' }}
      />
      <Show when={request.failure()}>
        {(failure) => (
          <Narrative purpose="annotation" meaning="failure" update="urgent">
            {failure()}
          </Narrative>
        )}
      </Show>
      <Action
        purpose="primary"
        operation={request.operation}
        dataSet={{ testid: Handles.authEmailRequestLink }}
      />
      <Show when={props.form.pendingLink() === null}>
        <Action
          purpose="support"
          label={t`I already have a link`}
          run={props.form.enterExistingLink}
          disabled={request.operation.phase() === 'loading'}
        />
      </Show>
    </>
  );
}

function EmailDeliveryNote(props: {
  address: string;
  failed: boolean;
}): JSX.Element {
  return (
    <Heading purpose="section">
      <Show when={props.failed} fallback={<Trans>Check {props.address}</Trans>}>
        <Trans>Couldn't send a new link to {props.address}</Trans>
      </Show>
    </Heading>
  );
}

function EmailLinkStep(props: { form: EmailSignInFormState }): JSX.Element {
  const { t } = useLingui();
  const existing = () => props.form.step() === 'existing';
  const resend = useEmailLinkRequest(() => props.form, 'resend');
  return (
    <>
      <Show when={!existing()}>
        <EmailDeliveryNote
          address={props.form.address().trim()}
          failed={resend.failure() !== undefined}
        />
      </Show>
      <Narrative purpose="explanation">
        <Trans>
          Open the link, or copy and paste it here. It works once and expires 10
          minutes after you request it.
        </Trans>
      </Narrative>
      <Field
        meaning="link"
        label={t`Sign-in link`}
        placeholder={t`Paste link or code`}
        help={t`On a phone, touch and hold to paste.`}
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
      <Section purpose="unit">
        <Show when={!existing()}>
          <EmailLinkRecovery resend={resend} />
        </Show>
        <Action
          purpose="support"
          label={
            existing() ? t`Back to email address` : t`Change email address`
          }
          run={props.form.changeAddress}
          dataSet={{ testid: Handles.authEmailChangeAddress }}
        />
      </Section>
    </>
  );
}

function EmailLinkRecovery(props: {
  resend: ReturnType<typeof useEmailLinkRequest>;
}): JSX.Element {
  return (
    <>
      <Show
        when={props.resend.failure()}
        fallback={
          <Narrative purpose="annotation" update="event">
            <Show
              when={props.resend.resent()}
              fallback={<Trans>No email? Check spam.</Trans>}
            >
              <Trans>New link requested</Trans>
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
        operation={props.resend.operation}
        dataSet={{ testid: Handles.authEmailResendLink }}
      />
    </>
  );
}
