import { createSteadyEffect } from '@platform/clock-client/steady';
import type { Continuation } from '@platform/ui-semantic-client/semantic-action';
import { OpeningHandles as Handles } from '@product/test-ids-shared/opening-handles';
import type { JSX } from '@solidjs/web';
import { type Accessor, createContext, useContext } from 'solid-js';

export type SignInCapabilities = {
  readonly google: boolean;
  readonly apple: boolean;
  readonly email: boolean;
  readonly ready: boolean;
  readonly askServer?: (() => void) | undefined;
  readonly copyAccountLink?: (() => Promise<void>) | undefined;
};

const DEFAULT_SIGN_IN_CAPABILITIES: SignInCapabilities = {
  google: false,
  apple: false,
  email: false,
  ready: true,
};

const Ctx = createContext<SignInCapabilities>(DEFAULT_SIGN_IN_CAPABILITIES);

/**
 * Optional integrations for the sign-in modal. Defaults to all off until a
 * parent provides values (providers from synced `client_config`, `email`
 * from the device's own environment).
 */
export function SignInCapabilitiesProvider(props: {
  readonly value: SignInCapabilities;
  readonly children: JSX.Element;
}): JSX.Element {
  const value: SignInCapabilities = {
    get google() {
      return props.value.google;
    },
    get apple() {
      return props.value.apple;
    },
    get email() {
      return props.value.email;
    },
    get ready() {
      return props.value.ready;
    },
    get copyAccountLink() {
      return props.value.copyAccountLink;
    },
    askServer: () => props.value.askServer?.(),
  };
  return <Ctx value={value}>{props.children}</Ctx>;
}

export function useSignInCapabilities(): SignInCapabilities {
  return useContext(Ctx);
}

export function useServerSignInMethods(shown: Accessor<boolean>): void {
  const capabilities = useSignInCapabilities();
  createSteadyEffect(
    () => shown(),
    (isShown) => {
      if (isShown) capabilities.askServer?.();
    }
  );
}

export function useEmailSignIn(
  start: () => void,
  continuation?: Accessor<Continuation | undefined>
) {
  const capabilities = useSignInCapabilities();
  const method = {
    start,
    testId: Handles.authMethodEmail,
    get continuation() {
      return continuation?.();
    },
  };
  return () => (capabilities.email ? method : undefined);
}
