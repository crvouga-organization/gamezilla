import {
  createSteadyEffect,
  createSteadySignal,
} from '@platform/clock-client/steady';
import { useLingui } from '@platform/lingui-solid-client/macro';
import type { SignInOptions } from '@platform/sign-in-shared/auth-client-port';
import type { OauthProviderId } from '@platform/sign-in-shared/sign-in-method';
import { createSubscriptionSignal } from '@platform/solid-context-client/subscription-signal';
import { useOutcome } from '@platform/ui-semantic-client/semantic-action';
import { Phrase } from '@platform/ui-semantic-client/semantic-content';
import { RecoveryCodeForm } from '@product/auth-passkey-client/recovery-code-dialog';
import { usePasskeyAttempts } from '@product/auth-passkey-client/use-passkey-attempts';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { type Accessor, Show, untrack } from 'solid-js';
import { useAuthClientPort } from './auth-client-provider';
import { EmailSignInForm } from './email-sign-in-form';
import { useSignInCapabilities } from './sign-in-capabilities-context';
import { linkRequiredOf, SignInModalView } from './sign-in-modal-view';
import { useMyId } from './use-current-user';
import { useEmailSignIn } from './use-email-sign-in';
import type { SignInPhase } from './use-sign-in-modal-lifecycle';
import {
  type UseSignInModalLifecycleResult,
  useSignInModalLifecycle,
} from './use-sign-in-modal-lifecycle';

export type SignInModalProps = {
  visible: boolean;
  onClose: () => void;
  /** True when resuming a sign-in that began before an OAuth redirect. */
  resumePending: boolean;
  /** True while synced sign-in method flags are still loading. */
  methodsLoading?: boolean | undefined;
  /** Enabled sign-in methods, in display order. */
  providers: readonly OauthProviderId[];
  signInUnavailableReason: string | null;
  onSignIn: (
    provider: OauthProviderId,
    options?: SignInOptions
  ) => Promise<void>;
  /** Decline a pending link: the new sign-in becomes its own account. */
  onCreateSeparate: (pendingLinkToken: string) => Promise<void>;
  onError?: ((error: Error) => void) | undefined;
};

function useResetOnClose(args: {
  visible: () => boolean;
  phase: Accessor<SignInPhase>;
  reset: () => void;
}): void {
  const wasVisibleRef = { current: false };
  createSteadyEffect(
    () => args.visible(),
    (visible) => {
      if (visible) {
        wasVisibleRef.current = true;
        return;
      }
      if (!wasVisibleRef.current) return;
      if (untrack(args.phase) === 'loading') return;
      args.reset();
    },
    { defer: true }
  );
}

function useModalPasskeys(start: UseSignInModalLifecycleResult['start']) {
  return usePasskeyAttempts({
    passkeys: useAuthClientPort().passkeys,
    playerId: useMyId(),
    start,
  });
}

type SignInActions = {
  readonly trigger: <A extends unknown[]>(
    runner: (...args: A) => Promise<void>,
    ...args: A
  ) => void;
  readonly dismissModal: () => void;
  readonly surfaceClose: () => void;
};

function useSignInActions(
  props: SignInModalProps,
  lifecycle: UseSignInModalLifecycleResult
): SignInActions {
  const port = useAuthClientPort();
  const anyMethod = () =>
    props.providers.length > 0 || port.passkeys !== undefined;
  const trigger = <A extends unknown[]>(
    runner: (...args: A) => Promise<void>,
    ...args: A
  ): void => {
    if (!anyMethod() || lifecycle.phase() === 'loading') return;
    void lifecycle.start(() => runner(...args));
  };

  const dismissModal = () => {
    lifecycle.dismiss();
    props.onClose();
  };

  const surfaceClose = () => {
    if (lifecycle.phase() === 'loading' && !props.resumePending) return;
    dismissModal();
  };

  return { trigger, dismissModal, surfaceClose };
}

function useSignedInToast(args: {
  phase: Accessor<SignInPhase>;
  savingCode: Accessor<boolean>;
  finish: () => void;
}): void {
  const { t } = useLingui();
  const report = useOutcome();
  const message = (
    <Phrase purpose="citation" testId={Handles.authSignInOutcome}>
      {t`Signed in`}
    </Phrase>
  );
  let told = false;
  createSteadyEffect(args.phase, (phase) => {
    if (phase === 'loading') told = false;
    if (phase !== 'success' || told) return;
    told = true;
    untrack(() => {
      if (!args.savingCode()) {
        report({
          result: 'completed',
          message,
          testId: Handles.authSignedInDone,
        });
      }
      args.finish();
    });
  });
}

function useSignInForm(
  props: SignInModalProps,
  lifecycle: UseSignInModalLifecycleResult,
  recover: UseSignInModalLifecycleResult['start']
) {
  const { t } = useLingui();
  const capabilities = useSignInCapabilities();
  const port = useAuthClientPort();
  const [step, setStep] = createSteadySignal(
    () => props.visible,
    (): 'recovery' | 'email' | null => null
  );
  const back = () => setStep(null);
  const recovery = {
    get title() {
      return t`Use a recovery code`;
    },
    back,
    content: () => (
      <RecoveryCodeForm
        onRecover={(code) => {
          back();
          void recover(async () =>
            port.passkeys?.attempt({ purpose: 'recover', code })
          );
        }}
      />
    ),
  };
  const email = {
    get title() {
      return t`Continue with email`;
    },
    back,
    content: () => {
      const form = useEmailSignIn({
        visible: () => step() === 'email',
        pendingLink: () => linkRequiredOf(lifecycle.error())?.token ?? null,
        start: (runner) => {
          back();
          return lifecycle.start(runner);
        },
      });
      return <EmailSignInForm form={form} />;
    },
  };
  return {
    current: () => {
      if (step() === 'recovery') return recovery;
      if (step() === 'email' && capabilities.email) return email;
      return null;
    },
    email: () => setStep('email'),
    recovery: () => setStep('recovery'),
  };
}

/** Signs a guest in to an account without leaving the screen they are on. */
export function SignInModal(props: SignInModalProps): JSX.Element {
  const lifecycle = useSignInModalLifecycle({
    resumePending: () => props.resumePending,
    onError: (error) => props.onError?.(error),
  });
  const passkeys = useModalPasskeys(lifecycle.start);
  const reset = () => {
    passkeys.reset();
    lifecycle.reset();
  };
  useResetOnClose({
    visible: () => props.visible,
    phase: lifecycle.phase,
    reset,
  });
  const form = useSignInForm(props, lifecycle, passkeys.recovering);
  const actions = useSignInActions(props, lifecycle);
  // The provider can publish the new code before the session finishes saving.
  // Let its acknowledgement own the dialog while the lifecycle completes.
  const unsaved = useAuthClientPort().passkeys?.unsavedRecoveryCode;
  const code = unsaved && createSubscriptionSignal(unsaved);
  const savingCode = () => Boolean(code?.());
  useSignedInToast({
    phase: lifecycle.phase,
    savingCode,
    finish: actions.dismissModal,
  });

  return (
    <Show when={!savingCode()}>
      <SignInModalView
        form={form.current()}
        visible={props.visible}
        phase={lifecycle.phase()}
        error={lifecycle.error()}
        methodsLoading={props.methodsLoading}
        providers={props.providers}
        signInUnavailableReason={props.signInUnavailableReason}
        onClose={props.onClose}
        onDismiss={actions.surfaceClose}
        onSignIn={(provider) => {
          actions.trigger(props.onSignIn, provider);
        }}
        onRetry={reset}
        onProveLink={(provider, token) => {
          actions.trigger(props.onSignIn, provider, { pendingLink: token });
        }}
        onSeparate={(token) => {
          actions.trigger(props.onCreateSeparate, token);
        }}
        onContinueWithEmail={form.email}
        passkeys={passkeys.choices}
        onUseRecoveryCode={passkeys.triedToReturn() ? form.recovery : null}
      />
    </Show>
  );
}
