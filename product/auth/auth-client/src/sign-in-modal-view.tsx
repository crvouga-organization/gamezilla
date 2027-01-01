import { createSteadyEffect } from '@platform/clock-client/steady';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { AuthLinkRequiredError } from '@platform/sign-in-client/auth-link-required-error';
import { PasskeyRefusedError } from '@platform/sign-in-shared/passkey-client';
import type { OauthProviderId } from '@platform/sign-in-shared/sign-in-method';
import {
  Action,
  type Continuation,
  useContinuation,
} from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import {
  useDeviceBack,
  useOptionalRouter,
} from '@platform/ui-semantic-client/semantic-navigation';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Loading } from '@platform/ui-semantic-client/semantic-state';
import { Prompt, Surface } from '@platform/ui-semantic-client/semantic-surface';
import type { PasskeyWays } from '@product/auth-passkey-client/passkey-method-row';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';
import { Match, Show, Switch, untrack } from 'solid-js';
import { authFlowReason } from './auth-flow-messages';
import { SignInLinkRequiredContent } from './sign-in-link-required';
import { SignInModalBody } from './sign-in-modal-body';
import type { SignInPhase } from './use-sign-in-modal-lifecycle';

export type SignInModalViewProps = {
  readonly visible: boolean;
  readonly form?: {
    readonly title: string;
    readonly back: () => void;
    readonly content: () => JSX.Element;
  } | null;
  /** Which face shows; `success` shows none (a toast says it instead). */
  readonly phase: SignInPhase;
  /** Why the last attempt failed, shown on the `error` face. */
  readonly error: Error | null;
  /** True while synced sign-in method flags are still loading. */
  readonly methodsLoading?: boolean | undefined;
  /** Enabled sign-in methods, in display order. */
  readonly providers: readonly OauthProviderId[];
  readonly signInUnavailableReason: string | null;
  /** The Close and Cancel buttons. */
  readonly onClose: () => void;
  /** The surface's own dismissal (close button, backdrop, Escape). */
  readonly onDismiss: () => void;
  readonly onSignIn: (provider: OauthProviderId) => void;
  readonly onRetry: () => void;
  /** Prove the existing account so the new method is linked to it. */
  readonly onProveLink: (provider: OauthProviderId, token: string) => void;
  /** Decline a pending link: the new sign-in becomes its own account. */
  readonly onSeparate: (token: string) => void;
  readonly onContinueWithEmail: () => void;
  /** Null where this device cannot use passkeys. */
  readonly passkeys: PasskeyWays | null;
  /** Offered after a passkey could not sign the person in. */
  readonly onUseRecoveryCode: (() => void) | null;
};

function useSignInNavigation(props: SignInModalViewProps) {
  const launcher = useContinuation({ reveal: true });
  const retry = useContinuation();
  const failed = () => props.phase === 'error' && !linkRequiredOf(props.error);
  createSteadyEffect(
    () => {
      if (failed()) return 'retry';
      if (props.phase === 'idle' && props.passkeys) return 'passkey';
      return null;
    },
    (step, previous) => {
      if (step === 'retry' || (step === 'passkey' && previous === 'retry'))
        retry.resume();
    },
    { defer: true }
  );
  const visible = () => props.visible && props.phase !== 'success';
  const dismiss = () => {
    const form = props.form;
    if (!form) return props.onDismiss();
    form.back();
    if (retryCode(props.error, props.onUseRecoveryCode)) retry.resume();
    else launcher.resume();
  };
  const router = useOptionalRouter();
  useDeviceBack(
    () => (visible() ? dismiss : undefined),
    untrack(() => router?.currentHref?.() ?? '/')
  );
  return { visible, dismiss, failed, launcher, retry };
}

/** Each phase starts with focus in its dialog. Forms replace the contents of that dialog. */
export function SignInModalView(props: SignInModalViewProps): JSX.Element {
  const { t } = useLingui();
  const { visible, dismiss, failed, launcher, retry } =
    useSignInNavigation(props);
  return (
    <Show keyed when={props.phase}>
      {(phase) => (
        <Surface
          step={{ initial: phase === 'idle', active: props.visible }}
          purpose="decision"
          visible={visible()}
          onClose={dismiss}
          title={
            props.form?.title ?? (failed() ? t`Sign-in failed` : t`Sign in`)
          }
          closeDataSet={{ testid: Handles.authModalClose }}
          dataSet={{ phase }}
        >
          <Show
            when={props.form}
            fallback={
              <SignInPhaseContent
                phase={phase}
                error={props.error}
                methodsLoading={props.methodsLoading}
                providers={props.providers}
                signInUnavailableReason={props.signInUnavailableReason}
                onClose={props.onClose}
                onSignIn={props.onSignIn}
                onRetry={props.onRetry}
                onProveLink={props.onProveLink}
                onSeparate={props.onSeparate}
                onContinueWithEmail={props.onContinueWithEmail}
                passkeys={props.passkeys}
                onUseRecoveryCode={props.onUseRecoveryCode}
                launcher={launcher}
                retry={retry}
              />
            }
          >
            {(form) => (
              <Prompt outcome="cancel" label={t`Back`} leave={dismiss}>
                {form().content()}
              </Prompt>
            )}
          </Show>
        </Surface>
      )}
    </Show>
  );
}

type PhaseProps = Omit<
  SignInModalViewProps,
  'visible' | 'onDismiss' | 'form'
> & {
  readonly launcher: Continuation;
  readonly retry: Continuation;
};

function SignInPhaseContent(props: PhaseProps): JSX.Element {
  const { t } = useLingui();
  return (
    <Switch>
      <Match when={props.phase === 'idle'}>
        <Prompt
          outcome="cancel"
          label={props.signInUnavailableReason !== null ? t`Close` : t`Not now`}
          leave={props.onClose}
        >
          <SignInModalBody
            methodsLoading={props.methodsLoading}
            providers={props.providers}
            signInUnavailableReason={props.signInUnavailableReason}
            onContinueWithEmail={props.onContinueWithEmail}
            continuation={props.launcher}
            retry={props.retry}
            onPress={props.onSignIn}
            passkeys={props.passkeys}
          />
        </Prompt>
      </Match>
      <Match when={props.phase === 'loading'}>
        <SignInLoadingContent />
      </Match>
      <Match when={props.phase === 'error' && linkRequiredOf(props.error)}>
        {(link) => (
          <SignInLinkRequiredContent
            link={link()}
            continuation={props.launcher}
            onProve={(provider) => props.onProveLink(provider, link().token)}
            onSeparate={() => props.onSeparate(link().token)}
            onClose={props.onClose}
            onContinueWithEmail={props.onContinueWithEmail}
          />
        )}
      </Match>
      <Match when={props.phase === 'error'}>
        <SignInErrorContent
          error={props.error}
          onClose={props.onClose}
          onRetry={props.onRetry}
          onUseRecoveryCode={props.onUseRecoveryCode}
          launcher={props.launcher}
          retry={props.retry}
        />
      </Match>
    </Switch>
  );
}

function SignInLoadingContent(): JSX.Element {
  const { t } = useLingui();
  return (
    <Section purpose="pending">
      <Loading scope="page" caption={t`Signing in…`} />
    </Section>
  );
}

export function linkRequiredOf(
  error: Error | null
): AuthLinkRequiredError | null {
  return error instanceof AuthLinkRequiredError ? error : null;
}

function retryCode(error: Error | null, use: (() => void) | null) {
  return error instanceof PasskeyRefusedError && error.refusal === 'wrong_code'
    ? use
    : null;
}

type FailureProps = Pick<
  PhaseProps,
  'error' | 'onClose' | 'onRetry' | 'onUseRecoveryCode' | 'launcher' | 'retry'
>;

function SignInErrorContent(props: FailureProps): JSX.Element {
  const { i18n, t } = useLingui();
  const recover = () => retryCode(props.error, props.onUseRecoveryCode);
  const codeButton = { testid: Handles.authRecoveryCodeUse };
  return (
    <Prompt outcome="cancel" label={t`Close`} leave={props.onClose}>
      <Section purpose="signIn" testId={Handles.authSignInFailed}>
        <Narrative
          purpose="explanation"
          update="urgent"
          testId={Handles.authSignInOutcome}
        >
          {authFlowReason(i18n(), props.error) ??
            t`Sign-in was cancelled or didn't finish.`}
        </Narrative>
        <Action
          purpose="primary"
          label={t`Try again`}
          continuation={props.retry}
          run={recover() ?? props.onRetry}
          dataSet={recover() ? codeButton : undefined}
        />
        <Show when={props.onUseRecoveryCode}>
          {(use) => (
            <Action
              purpose="support"
              label={
                recover() ? t`Other sign-in methods` : t`Use a recovery code`
              }
              continuation={props.launcher}
              run={() => (recover() ? props.onRetry() : use()())}
              dataSet={recover() ? undefined : codeButton}
            />
          )}
        </Show>
      </Section>
    </Prompt>
  );
}
