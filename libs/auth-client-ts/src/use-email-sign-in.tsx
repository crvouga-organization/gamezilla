import type { I18n } from '@lingui/core';
import type { AuthClientPort } from '@pkgs/auth-root-shared-ts/auth-client-port';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import {
  type Operation,
  useOperation,
} from '@pkgs/ui-semantic-client-ts/semantic-action';

import { type Accessor, createEffect, createSignal } from 'solid-js';
import { useAuthClientPort } from './auth-client-provider';
import { authFlowErrorMessage } from './auth-flow-messages';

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

function addressLooksValid(address: string): boolean {
  return /^\S+@\S+$/.test(address.trim());
}

async function requestEmailLinkWithMessage(
  request: EmailLinkRequest
): Promise<void> {
  const options =
    request.pendingLink === null ? {} : { pendingLink: request.pendingLink };
  try {
    await request.port.requestEmailLink(request.address, options);
  } catch (error) {
    const err = error instanceof Error ? error : new Error(String(error));
    throw new Error(authFlowErrorMessage(request.i18n(), err));
  }
}

function useLinkRequests(args: {
  readonly address: Accessor<string>;
  readonly pendingLink: Accessor<string | null>;
  readonly onRequested: () => void;
}): { readonly request: Operation; readonly resend: Operation } {
  const { i18n, t } = useLingui();
  const port = useAuthClientPort();
  const send = () =>
    requestEmailLinkWithMessage({
      port,
      i18n,
      address: args.address().trim(),
      pendingLink: args.pendingLink(),
    });
  const request: Operation = useOperation({
    get labels() {
      return {
        idle: t`Email me a link`,
        loading: t`Sending…`,
        error: request.error()?.message ?? t`Couldn't send the link`,
      };
    },
    get disabled() {
      return !addressLooksValid(args.address());
    },
    operation: send,
    onSuccess: args.onRequested,
  });
  const resend: Operation = useOperation({
    get labels() {
      return {
        idle: t`Send a new link`,
        loading: t`Sending…`,
        success: t`New link sent`,
        error: resend.error()?.message ?? t`Couldn't send the link`,
      };
    },
    operation: send,
  });
  return { request, resend };
}

export function useEmailSignIn(params: EmailSignInParams) {
  const port = useAuthClientPort();
  const [step, setStep] = createSignal<EmailSignInStep>('address');
  const [address, setAddress] = createSignal('');
  const [link, setLink] = createSignal('');
  const { request, resend } = useLinkRequests({
    address,
    pendingLink: params.pendingLink,
    onRequested: () => setStep('link'),
  });
  const changeAddress = () => {
    setLink('');
    request.reset();
    resend.reset();
    setStep('address');
  };
  createEffect(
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
    linkPresent: () => link().trim().length > 0,
    changeAddress,
    signIn,
  };
}

export type EmailSignInForm = ReturnType<typeof useEmailSignIn>;
