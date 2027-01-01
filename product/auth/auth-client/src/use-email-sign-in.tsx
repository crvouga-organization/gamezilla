import { createSteadyEffect } from '@platform/clock-client/steady';
import { HttpNetworkError } from '@platform/http-client-shared/http-network-error';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { EmailLinkRefusedError } from '@platform/sign-in-client/email-link-refused-error';
import {
  type Operation,
  useOperation,
} from '@platform/ui-semantic-client/semantic-action';

import { type Accessor, createSignal } from 'solid-js';
import { useAuthClientPort } from './auth-client-provider';
import { authFlowReason } from './auth-flow-messages';

export type EmailSignInStep = 'address' | 'link' | 'existing';

export type EmailSignInParams = {
  visible: Accessor<boolean>;
  start: (runner: () => Promise<void>) => Promise<void>;
  pendingLink: Accessor<string | null>;
};

export function addressLooksValid(address: string): boolean {
  const email = address.trim();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function useDeliveryLimit(address: Accessor<string>) {
  const [limited, setLimited] = createSignal<readonly string[]>([]);
  return {
    applies: () => limited().includes(address().trim().toLowerCase()),
    remember: (recipient: string) =>
      setLimited((addresses) => [...addresses, recipient.toLowerCase()]),
    clear: () => setLimited([]),
  };
}

export function useEmailSignIn(params: EmailSignInParams) {
  const port = useAuthClientPort();
  const [step, setStep] = createSignal<EmailSignInStep>('address');
  const [address, setAddress] = createSignal('');
  const [link, setLink] = createSignal('');
  const limit = useDeliveryLimit(address);
  const changeAddress = () => {
    setLink('');
    setStep('address');
  };
  createSteadyEffect(
    () => params.visible(),
    (visible) => {
      if (!visible) return;
      setAddress('');
      limit.clear();
      changeAddress();
    }
  );
  const signIn = () => {
    const pasted = link().trim();
    if (pasted.length === 0) return;
    setLink('');
    void params.start(() => port.signInWithEmailLink(pasted));
  };
  return {
    step,
    address,
    setAddress,
    link,
    setLink,
    limit,
    pendingLink: params.pendingLink,
    showLink: () => setStep('link'),
    enterExistingLink: () => setStep('existing'),
    linkPresent: () => link().trim().length > 0,
    changeAddress,
    signIn,
  };
}

export type EmailSignInForm = ReturnType<typeof useEmailSignIn>;

function useDeliveryFailure(
  form: Accessor<EmailSignInForm>,
  operation: Operation
) {
  const { i18n, t } = useLingui();
  return () => {
    if (form().limit.applies())
      return t`Too many attempts. Try an unused link or close this and come back later.`;
    const error = operation.error();
    if (error instanceof HttpNetworkError)
      return t`Sending a link needs a connection. Go online and try again.`;
    return authFlowReason(i18n(), error) ?? operation.failureMessage();
  };
}

export function useEmailLinkRequest(
  form: Accessor<EmailSignInForm>,
  purpose: 'request' | 'resend'
) {
  const { t } = useLingui();
  const port = useAuthClientPort();
  const [resent, setResent] = createSignal(false);
  const disabled = () =>
    form().limit.applies() || !addressLooksValid(form().address());
  const operation = useOperation({
    inlineError: true,
    get labels() {
      return {
        idle: purpose === 'resend' ? t`Send a new link` : t`Email me a link`,
        loading: t`Sending…`,
        error: t`Couldn't send the link`,
      };
    },
    get disabled() {
      return disabled();
    },
    operation: async (allowDeparture) => {
      if (disabled()) return 'declined';
      // Leaving this step cannot unsend the email. Keep Escape and Back equivalent.
      allowDeparture();
      const current = form();
      const recipient = current.address().trim();
      const pendingLink = current.pendingLink();
      setResent(false);
      try {
        await port.requestEmailLink(
          recipient,
          pendingLink === null ? {} : { pendingLink }
        );
      } catch (error) {
        if (
          error instanceof EmailLinkRefusedError &&
          error.refusal === 'throttled'
        )
          current.limit.remember(recipient);
        if (recipient === current.address().trim()) throw error;
      }
      return recipient === current.address().trim() ? undefined : 'handled';
    },
    onSuccess: () => {
      if (purpose === 'resend') setResent(true);
      else form().showLink();
    },
  });
  return {
    operation,
    resent,
    submit: () => {
      if (!disabled()) void operation.run();
    },
    failure: useDeliveryFailure(form, operation),
  };
}
