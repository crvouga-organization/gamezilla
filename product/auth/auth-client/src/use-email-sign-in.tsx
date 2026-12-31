import type { I18n } from '@lingui/core';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { useLingui } from '@platform/lingui-solid-client/macro';
import type { AuthClientPort } from '@platform/sign-in-shared/auth-client-port';
import {
  type Operation,
  useOperation,
} from '@platform/ui-semantic-client/semantic-action';

import { type Accessor, createSignal } from 'solid-js';
import { useAuthClientPort } from './auth-client-provider';
import { explainingAuthFailure } from './auth-flow-messages';

export type EmailSignInStep = 'address' | 'link';

export type EmailSignInParams = {
  visible: Accessor<boolean>;
  start: (runner: () => Promise<void>) => Promise<void>;
  pendingLink: Accessor<string | null>;
};

type LinguiI18n = Accessor<I18n>;

type EmailLinkRequest = {
  readonly port: AuthClientPort;
  readonly i18n: LinguiI18n;
  readonly address: string;
  readonly pendingLink: string | null;
};

export function addressLooksValid(address: string): boolean {
  const email = address.trim();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function requestEmailLink(request: EmailLinkRequest): Promise<void> {
  const options =
    request.pendingLink === null ? {} : { pendingLink: request.pendingLink };
  return explainingAuthFailure(request.i18n(), () =>
    request.port.requestEmailLink(request.address, options)
  );
}

function useLinkRequests(args: {
  readonly address: Accessor<string>;
  readonly pendingLink: Accessor<string | null>;
  readonly onRequested: () => void;
  readonly onResent: () => void;
}): { readonly request: Operation; readonly resend: Operation } {
  const { i18n, t } = useLingui();
  const port = useAuthClientPort();
  const send = () =>
    requestEmailLink({
      port,
      i18n,
      address: args.address().trim(),
      pendingLink: args.pendingLink(),
    });
  const request = useOperation({
    inlineError: true,
    get labels() {
      return {
        idle: t`Email me a link`,
        loading: t`Sending…`,
        error: t`Couldn't send the link`,
      };
    },
    get disabled() {
      return !addressLooksValid(args.address());
    },
    operation: send,
    onSuccess: args.onRequested,
  });
  const resend = useOperation({
    inlineError: true,
    get labels() {
      return {
        idle: t`Send a new link`,
        loading: t`Sending…`,
        error: t`Couldn't send the link`,
      };
    },
    operation: send,
    onSuccess: args.onResent,
  });
  return { request, resend };
}

export function useEmailSignIn(params: EmailSignInParams) {
  const port = useAuthClientPort();
  const [step, setStep] = createSignal<EmailSignInStep>('address');
  const [address, setAddress] = createSignal('');
  const [link, setLink] = createSignal('');
  const [resent, setResent] = createSignal(false);
  const { request, resend } = useLinkRequests({
    address,
    pendingLink: params.pendingLink,
    onRequested: () => setStep('link'),
    onResent: () => setResent(true),
  });
  const changeAddress = () => {
    setLink('');
    setResent(false);
    request.reset();
    resend.reset();
    setStep('address');
  };
  createSteadyEffect(
    () => params.visible(),
    (visible) => {
      if (!visible) return;
      setAddress('');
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
    request,
    resend,
    resent,
    linkPresent: () => link().trim().length > 0,
    changeAddress,
    signIn,
  };
}

export type EmailSignInForm = ReturnType<typeof useEmailSignIn>;
