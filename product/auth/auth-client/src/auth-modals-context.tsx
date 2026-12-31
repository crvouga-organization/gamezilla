import { createSteadyEffect } from '@platform/clock-client/steady';
import { useLogger } from '@platform/logger-client/solid';
import type { SignInOptions } from '@platform/sign-in-shared/auth-client-port';
import type { OauthProviderId } from '@platform/sign-in-shared/sign-in-method';
import { createSubscriptionSignal } from '@platform/solid-context-client/subscription-signal';
import {
  PasskeyLabelProvider,
  type UsePasskeyLabel,
} from '@product/auth-passkey-client/passkey-label-context';
import type { RecoveryCodeDialogProps } from '@product/auth-passkey-client/recovery-code-dialog';
import {
  HOSTED_SIGN_IN_UNAVAILABLE_REASON,
  NO_SIGN_IN_METHODS_REASON,
} from '@product/auth-shared/auth-errors';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  type Component,
  createComponent,
  createContext,
  createMemo,
  createSignal,
  dynamicComponent,
  Show,
  untrack,
  useContext,
} from 'solid-js';
import { useAuthClientPort } from './auth-client-provider';
import { useConfigService } from './config-service-context';
import {
  useServerSignInMethods,
  useSignInCapabilities,
} from './sign-in-capabilities-context';
import type { SignInModalProps } from './sign-in-modal';
import { useSignInPending } from './sign-in-pending';
import type { SignOutConfirmationModalProps } from './sign-out-confirmation-modal';
import { useSignIn } from './use-sign-in';
import { useSignOut } from './use-sign-out';

type AuthModals = {
  signInModalOpen: Accessor<boolean>;
  openSignInModal: () => void;
  closeSignInModal: () => void;
  signOutConfirmOpen: Accessor<boolean>;
  openSignOutConfirm: () => void;
  closeSignOutConfirm: () => void;
};

const Ctx = createContext<AuthModals>();

function SignInModalSlot(props: {
  readonly signInModal: Component<SignInModalProps>;
  readonly connection: ReturnType<typeof useSignInModalConnection>;
}): JSX.Element {
  const SignInModal = dynamicComponent(() => props.signInModal);
  return (
    <Show when={props.connection.visible()}>
      <SignInModal
        visible={props.connection.visible()}
        onClose={props.connection.onClose}
        resumePending={props.connection.resumePending()}
        methodsLoading={props.connection.methodsLoading()}
        providers={props.connection.providers()}
        signInUnavailableReason={props.connection.signInUnavailableReason()}
        onSignIn={props.connection.onSignIn}
        onCreateSeparate={props.connection.onCreateSeparate}
        onError={props.connection.onError}
      />
    </Show>
  );
}

function RecoveryCodeSlot(props: {
  readonly dialog: Component<RecoveryCodeDialogProps>;
}): JSX.Element {
  const unsaved = useAuthClientPort().passkeys?.unsavedRecoveryCode;
  const code = unsaved && createSubscriptionSignal(unsaved);
  const Dialog = dynamicComponent(() => props.dialog);
  return (
    <Show when={code?.()}>
      {(shown) => (
        <Dialog code={shown()} onSaved={() => unsaved?.publish(null)} />
      )}
    </Show>
  );
}

export function AuthModalsProviderCore(props: {
  readonly signInModal: Component<SignInModalProps>;
  readonly signOutModal: Component<SignOutConfirmationModalProps>;
  readonly recoveryCodeDialog: Component<RecoveryCodeDialogProps>;
  readonly usePasskeyLabel: UsePasskeyLabel;
  readonly children: JSX.Element;
}): JSX.Element {
  const [signInModalOpen, setSignInModalOpen] = createSignal(false);
  const [signOutConfirmOpen, setSignOutConfirmOpen] = createSignal(false);
  const signOut = useSignOut();
  const readLabel = untrack(() => props.usePasskeyLabel);

  const openSignInModal = () => setSignInModalOpen(true);
  const closeSignInModal = () => setSignInModalOpen(false);
  const openSignOutConfirm = () => setSignOutConfirmOpen(true);
  const closeSignOutConfirm = () => setSignOutConfirmOpen(false);
  const connection = useSignInModalConnection({
    signInModalOpen,
    openSignInModal,
    closeSignInModal,
  });

  const value: AuthModals = {
    signInModalOpen,
    openSignInModal,
    closeSignInModal,
    signOutConfirmOpen,
    openSignOutConfirm,
    closeSignOutConfirm,
  };

  return (
    <Ctx value={value}>
      <PasskeyLabelProvider value={readLabel}>
        {props.children}
        <SignInModalSlot
          signInModal={props.signInModal}
          connection={connection}
        />
      </PasskeyLabelProvider>
      <RecoveryCodeSlot dialog={props.recoveryCodeDialog} />
      <Show when={signOutConfirmOpen()}>
        {createComponent(props.signOutModal, {
          get visible() {
            return signOutConfirmOpen();
          },
          onClose: closeSignOutConfirm,
          signOut,
        })}
      </Show>
    </Ctx>
  );
}

function useSignInModalConnection(args: {
  signInModalOpen: Accessor<boolean>;
  openSignInModal: () => void;
  closeSignInModal: () => void;
}) {
  const apiUrl = useConfigService().getApiUrl();
  const port = useAuthClientPort();
  const { signInWith, createSeparateAccount } = useSignIn();
  const capabilities = useSignInCapabilities();
  const signInLog = useLogger('auth-sign-in');
  const { pending, isHydrated } = useSignInPending();
  const resumePending = createMemo(() => isHydrated() && pending() !== null);

  createSteadyEffect(
    () => resumePending(),
    (value) => {
      if (value) args.openSignInModal();
    },
    { defer: true }
  );

  const onError = (err: Error) => {
    signInLog.error('sign in failed', { error: err.message });
  };

  const apiReachable = apiUrl.trim().length > 0;
  const methodsLoading = createMemo(() => !capabilities.ready);
  const providers = createMemo<readonly OauthProviderId[]>(() => {
    if (methodsLoading() || !apiReachable) return [];
    return [
      ...(capabilities.google ? (['google'] as const) : []),
      ...(capabilities.apple ? (['apple'] as const) : []),
    ];
  });
  const anyMethod = createMemo(
    () =>
      providers().length > 0 || (apiReachable && port.passkeys !== undefined)
  );
  const visible = createMemo(() => args.signInModalOpen() || resumePending());
  useServerSignInMethods(visible);
  const signInUnavailableReason = createMemo<string | null>(() =>
    methodsLoading() || anyMethod()
      ? null
      : apiReachable
        ? NO_SIGN_IN_METHODS_REASON
        : HOSTED_SIGN_IN_UNAVAILABLE_REASON
  );
  return {
    visible,
    onClose: args.closeSignInModal,
    resumePending,
    methodsLoading,
    providers,
    signInUnavailableReason,
    onSignIn: async (provider: OauthProviderId, options?: SignInOptions) => {
      await signInWith(provider, options);
    },
    onCreateSeparate: async (token: string) => {
      await createSeparateAccount(token);
    },
    onError,
  };
}

function useAuthModals(): AuthModals {
  return useContext(Ctx);
}

export function useSignInModal(): {
  open: () => void;
  close: () => void;
  isOpen: Accessor<boolean>;
} {
  const m = useAuthModals();
  return {
    open: m.openSignInModal,
    close: m.closeSignInModal,
    isOpen: m.signInModalOpen,
  };
}

export function useSignOutModal(): {
  open: () => void;
  close: () => void;
  isOpen: Accessor<boolean>;
} {
  const m = useAuthModals();
  return {
    open: m.openSignOutConfirm,
    close: m.closeSignOutConfirm,
    isOpen: m.signOutConfirmOpen,
  };
}
