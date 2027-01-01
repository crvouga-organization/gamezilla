import { listFormat } from '@platform/intl-format-client/intl-format';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import type { OauthProviderId } from '@platform/sign-in-shared/sign-in-method';
import {
  Action,
  type Continuation,
  useOperation,
} from '@platform/ui-semantic-client/semantic-action';
import {
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import { SignInMethods } from '@platform/ui-semantic-client/semantic-field';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import {
  CreatePasskeyAccount,
  PasskeySignIn,
  type PasskeyWays,
} from '@product/auth-passkey-client/passkey-method-row';
import { NO_SIGN_IN_METHODS_REASON } from '@product/auth-shared/auth-errors';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import { providerName } from './auth-flow-messages';
import {
  useEmailSignIn,
  useSignInCapabilities,
} from './sign-in-capabilities-context';

function signInMethodTestId(provider: OauthProviderId): string {
  return provider === 'apple'
    ? Handles.authMethodApple
    : Handles.authMethodGoogle;
}

type SignInModalBodyProps = {
  methodsLoading?: boolean | undefined;
  /** Enabled sign-in methods, in display order. */
  providers: readonly OauthProviderId[];
  signInUnavailableReason: string | null;
  onPress: (provider: OauthProviderId) => void;
  onContinueWithEmail: () => void;
  continuation?: Continuation | undefined;
  retry?: Continuation | undefined;
  passkeys: PasskeyWays | null;
};

export function SignInModalBody(props: SignInModalBodyProps): JSX.Element {
  const email = useEmailSignIn(
    () => props.onContinueWithEmail(),
    () => props.continuation
  );
  const noMethods = () =>
    props.signInUnavailableReason === NO_SIGN_IN_METHODS_REASON &&
    !props.methodsLoading &&
    props.providers.length === 0 &&
    email() === undefined &&
    props.passkeys === null;
  const passkey = () => {
    const ways = props.passkeys;
    return ways === null
      ? undefined
      : () => <PasskeySignIn signIn={ways.signIn} continuation={props.retry} />;
  };
  return (
    <>
      <Show
        when={!noMethods()}
        fallback={
          <Narrative purpose="explanation">
            <Trans>
              No sign-in methods are available here. You can keep playing as a
              guest.
            </Trans>
          </Narrative>
        }
      >
        <SignInMethods
          purpose="authenticate"
          checking={props.methodsLoading === true}
          providers={props.providers}
          email={email()}
          onSelect={props.onPress}
          unavailableReason={props.signInUnavailableReason}
          benefit={
            <Trans>
              Use your usual sign-in method. Your guest progress is kept only
              when you create a new account.
            </Trans>
          }
          passkey={passkey()}
          testId={signInMethodTestId}
        />
      </Show>
      <Show
        when={props.passkeys}
        fallback={
          <PasskeyElsewhere
            checking={props.methodsLoading === true}
            providers={props.providers}
          />
        }
      >
        {(ways) => <CreatePasskeyAccount create={ways().create} />}
      </Show>
    </>
  );
}

function PasskeyElsewhere(props: {
  readonly checking: boolean;
  readonly providers: readonly OauthProviderId[];
}): JSX.Element {
  const { i18n, t } = useLingui();
  const capabilities = useSignInCapabilities();
  const returnHere = () => {
    if (props.checking) return null;
    if (props.providers.length === 0) {
      return capabilities.email
        ? t`Use email here only if it’s already linked to that account.`
        : null;
    }
    const options = listFormat(i18n().locale, { type: 'disjunction' }).format(
      props.providers.map((provider) => providerName(i18n(), provider))
    );
    return t`In Account, connect ${options} under Sign-in methods. Return here and sign in with that method.`;
  };
  return (
    <Section purpose="signIn">
      <Narrative
        purpose="annotation"
        dataSet={{ testid: Handles.authPasskeyElsewhere }}
      >
        <Trans>
          Passkeys don't work here. Open the website in a browser with your
          passkey and sign in there.
        </Trans>{' '}
        {returnHere()}
      </Narrative>
      <Show when={capabilities.copyAccountLink}>
        {(copy) => <CopyWebsiteLink copy={copy()} />}
      </Show>
    </Section>
  );
}

function CopyWebsiteLink(props: {
  readonly copy: () => Promise<void>;
}): JSX.Element {
  const { t } = useLingui();
  const [copied, setCopied] = createSignal(false);
  const label = (
    <Phrase purpose="citation" update="event">
      {copied() ? t`Link copied` : t`Copy website link`}
    </Phrase>
  );
  const copy = useOperation({
    operation: (allowDeparture) => {
      allowDeparture();
      setCopied(false);
      return props.copy();
    },
    outcome: 'copy',
    inlineError: true,
    onSuccess: () => setCopied(true),
    get labels() {
      return {
        idle: label,
        loading: t`Copying…`,
        error: t`Couldn't copy the link. Open Account on the website instead.`,
      };
    },
  });
  return (
    <>
      <Action purpose="support" task="copy" operation={copy} />
      <Show when={copy.failureMessage()}>
        {(failure) => (
          <Narrative purpose="annotation" meaning="failure" update="urgent">
            {failure()}
          </Narrative>
        )}
      </Show>
    </>
  );
}
