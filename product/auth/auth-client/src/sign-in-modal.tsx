import {
  createSteadyEffect,
  createSteadySignal,
} from '@platform/clock-client/steady';
import { useLingui } from '@platform/lingui-solid-client/macro';
import type { SignInOptions } from '@platform/sign-in-shared/auth-client-port';
import type { OauthProviderId } from '@platform/sign-in-shared/sign-in-method';
import { useOutcome } from '@platform/ui-semantic-client/semantic-action';
import { Phrase } from '@platform/ui-semantic-client/semantic-content';
import { RecoveryCodeSurface } from '@product/auth-passkey-client/recovery-code-dialog';
import { usePasskeyAttempts } from '@product/auth-passkey-client/use-passkey-attempts';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { type Accessor, Show, untrack } from 'solid-js';
import { useAuthClientPort } from './auth-client-provider';
import { EmailSignInSurface } from './email-sign-in-surface';
import { useSignInCapabilities } from './sign-in-capabilities-context';
import { linkRequiredOf, SignInModalView } from './sign-in-modal-view';
import { useMyId } from './use-current-user';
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

function useFollowUpSurface(args: {
  visible: () => boolean;
  start: (runner: () => Promise<void>) => Promise<void>;
}) {
  const [open, setOpen] = createSteadySignal(args.visible, () => false);
  return {
    visible: () => args.visible() && open(),
    open: () => setOpen(true),
    close: () => setOpen(false),
    start: (runner: () => Promise<void>): Promise<void> => {
      setOpen(false);
      return args.start(runner);
    },
  };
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
      report({
        result: 'completed',
        message,
        testId: Handles.authSignedInDone,
      });
      args.finish();
    });
  });
}

function RecoverySurface(props: {
  readonly surface: ReturnType<typeof useFollowUpSurface>;
}): JSX.Element {
  const port = useAuthClientPort();
  return (
    <Show when={props.surface.visible()}>
      <RecoveryCodeSurface
        visible={props.surface.visible()}
        onClose={props.surface.close}
        onRecover={(code) => {
          void props.surface.start(async () =>
            port.passkeys?.attempt({ purpose: 'recover', code })
          );
        }}
      />
    </Show>
  );
}

/** Signs a guest in to an account without leaving the screen they are on. */
export function SignInModal(props: SignInModalProps): JSX.Element {
  const capabilities = useSignInCapabilities();
  const lifecycle = useSignInModalLifecycle({
    resumePending: () => props.resumePending,
    onError: (error) => props.onError?.(error),
  });
  useResetOnClose({
    visible: () => props.visible,
    phase: lifecycle.phase,
    reset: lifecycle.reset,
  });
  const passkeys = useModalPasskeys(lifecycle.start);
  const recovery = useFollowUpSurface({
    visible: () => props.visible,
    start: passkeys.recovering,
  });
  const email = useFollowUpSurface({
    visible: () => props.visible,
    start: lifecycle.start,
  });
  const actions = useSignInActions(props, lifecycle);
  useSignedInToast({ phase: lifecycle.phase, finish: actions.dismissModal });

  return (
    <>
      <SignInModalView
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
        onRetry={lifecycle.reset}
        onProveLink={(provider, token) => {
          actions.trigger(props.onSignIn, provider, { pendingLink: token });
        }}
        onSeparate={(token) => {
          actions.trigger(props.onCreateSeparate, token);
        }}
        onContinueWithEmail={email.open}
        passkeys={passkeys.choices}
        onUseRecoveryCode={passkeys.triedToReturn() ? recovery.open : null}
      />
      <RecoverySurface surface={recovery} />
      <Show when={capabilities.email && email.visible()}>
        <EmailSignInSurface
          visible={email.visible()}
          onClose={email.close}
          start={email.start}
          pendingLink={linkRequiredOf(lifecycle.error())?.token ?? null}
        />
      </Show>
    </>
  );
}
