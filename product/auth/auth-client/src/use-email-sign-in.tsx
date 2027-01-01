import { createSteadyEffect } from '@platform/clock-client/steady';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { EmailLinkRefusedError } from '@platform/sign-in-client/email-link-refused-error';
import { useOperation } from '@platform/ui-semantic-client/semantic-action';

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
    useExisting: () => setStep('existing'),
    linkPresent: () => link().trim().length > 0,
    changeAddress,
    signIn,
  };
}

export type EmailSignInForm = ReturnType<typeof useEmailSignIn>;

export function useEmailLinkRequest(
  form: Accessor<EmailSignInForm>,
  purpose: 'request' | 'resend'
) {
  const { i18n, t } = useLingui();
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
    operation: async () => {
      const recipient = form().address().trim();
      const pendingLink = form().pendingLink();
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
          form().limit.remember(recipient);
        if (recipient === form().address().trim()) throw error;
      }
      return recipient === form().address().trim() ? undefined : 'handled';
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
    failure: () =>
      form().limit.applies()
        ? t`Too many attempts. Check for an unused link in your inbox or spam, or try again later.`
        : (authFlowReason(i18n(), operation.error()) ??
          operation.failureMessage()),
  };
}
