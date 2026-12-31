import { useLingui } from '@platform/lingui-solid-client/macro';
import { AuthLinkRequiredError } from '@platform/sign-in-client/auth-link-required-error';
import type { OauthProviderId } from '@platform/sign-in-shared/sign-in-method';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Failure, Loading } from '@platform/ui-semantic-client/semantic-state';
import { Prompt, Surface } from '@platform/ui-semantic-client/semantic-surface';
import type { PasskeyWays } from '@product/auth-passkey-client/passkey-method-row';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';
import { Match, Show, Switch } from 'solid-js';
import { authFlowReason } from './auth-flow-messages';
import { SignInLinkRequiredContent } from './sign-in-link-required';
import { SignInModalBody } from './sign-in-modal-body';
import type { SignInPhase } from './use-sign-in-modal-lifecycle';

export type SignInModalViewProps = {
  readonly visible: boolean;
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

type SignInFace = 'idle' | 'loading' | 'error';

/**
 * The sign-in dialog, presentational: one surface whose content follows the
 * active phase (choose a method, signing in, failed or connect-your-accounts).
 * `SignInModal` runs the sign-in lifecycle and the email surface around it.
 */
export function SignInModalView(props: SignInModalViewProps): JSX.Element {
  const { t } = useLingui();
  const face = (): SignInFace =>
    props.phase === 'success' ? 'idle' : props.phase;
  return (
    <Surface
      step={{ initial: face() === 'idle', active: props.visible }}
      purpose="decision"
      visible={props.visible && props.phase !== 'success'}
      onClose={props.onDismiss}
      title={t`Sign in`}
      closeDataSet={{ testid: Handles.authModalClose }}
      dataSet={{ phase: props.phase }}
    >
      <SignInPhaseContent
        face={face()}
        unavailable={props.signInUnavailableReason !== null}
        error={() => props.error}
        onClose={props.onClose}
        onRetry={props.onRetry}
        onProveLink={props.onProveLink}
        onSeparate={props.onSeparate}
        onContinueWithEmail={props.onContinueWithEmail}
        onUseRecoveryCode={props.onUseRecoveryCode}
        idleBody={
          <SignInModalBody
            methodsLoading={props.methodsLoading}
            providers={props.providers}
            signInUnavailableReason={props.signInUnavailableReason}
            onContinueWithEmail={props.onContinueWithEmail}
            onPress={props.onSignIn}
            passkeys={props.passkeys}
          />
        }
      />
    </Surface>
  );
}

function SignInPhaseContent(props: {
  face: SignInFace;
  unavailable: boolean;
  error: () => Error | null;
  onClose: () => void;
  onRetry: () => void;
  onProveLink: (provider: OauthProviderId, token: string) => void;
  onSeparate: (token: string) => void;
  onContinueWithEmail: () => void;
  onUseRecoveryCode: (() => void) | null;
  idleBody: JSX.Element;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Switch>
      <Match when={props.face === 'idle'}>
        <Prompt
          outcome="cancel"
          label={props.unavailable ? t`Close` : t`Not now`}
          leave={props.onClose}
        >
          {props.idleBody}
        </Prompt>
      </Match>
      <Match when={props.face === 'loading'}>
        <SignInLoadingContent />
      </Match>
      <Match when={props.face === 'error'}>
        <SignInFailureContent
          error={props.error}
          onClose={props.onClose}
          onRetry={props.onRetry}
          onProveLink={props.onProveLink}
          onSeparate={props.onSeparate}
          onContinueWithEmail={props.onContinueWithEmail}
          onUseRecoveryCode={props.onUseRecoveryCode}
        />
      </Match>
    </Switch>
  );
}

function SignInLoadingContent(): JSX.Element {
  const { t } = useLingui();
  return (
    <StateArea>
      <Loading scope="page" caption={t`Signing in…`} />
    </StateArea>
  );
}

function SignInFailureContent(props: {
  error: () => Error | null;
  onClose: () => void;
  onRetry: () => void;
  onProveLink: (provider: OauthProviderId, token: string) => void;
  onSeparate: (token: string) => void;
  onContinueWithEmail: () => void;
  onUseRecoveryCode: (() => void) | null;
}): JSX.Element {
  return (
    <Show
      when={linkRequiredOf(props.error())}
      fallback={
        <SignInErrorContent
          error={props.error}
          onClose={props.onClose}
          onRetry={props.onRetry}
          onUseRecoveryCode={props.onUseRecoveryCode}
        />
      }
    >
      {(link) => (
        <SignInLinkRequiredContent
          link={link()}
          onProve={(provider) => props.onProveLink(provider, link().token)}
          onSeparate={() => props.onSeparate(link().token)}
          onClose={props.onClose}
          onContinueWithEmail={props.onContinueWithEmail}
        />
      )}
    </Show>
  );
}

export function linkRequiredOf(
  error: Error | null
): AuthLinkRequiredError | null {
  return error instanceof AuthLinkRequiredError ? error : null;
}

function SignInErrorContent(props: {
  error: () => Error | null;
  onClose: () => void;
  onRetry: () => void;
  onUseRecoveryCode: (() => void) | null;
}): JSX.Element {
  const { i18n, t } = useLingui();
  return (
    <Section purpose="unit" testId={Handles.authSignInFailed}>
      <Prompt outcome="cancel" label={t`Close`} leave={props.onClose}>
        <StateArea outcome>
          <Failure
            scope="page"
            title={t`Sign-in failed`}
            body={
              authFlowReason(i18n(), props.error()) ??
              t`Sign-in was cancelled or didn't finish.`
            }
            retry={{ label: t`Try again`, onClick: props.onRetry }}
          />
        </StateArea>
        <Show when={props.onUseRecoveryCode}>
          {(use) => (
            <Action
              purpose="support"
              label={t`Use a recovery code`}
              run={() => use()()}
              dataSet={{ testid: Handles.authRecoveryCodeUse }}
            />
          )}
        </Show>
      </Prompt>
    </Section>
  );
}

function StateArea(props: {
  children: JSX.Element;
  outcome?: boolean;
}): JSX.Element {
  return (
    <Section
      purpose="pending"
      testId={props.outcome ? Handles.authSignInOutcome : undefined}
    >
      {props.children}
    </Section>
  );
}
