import { Trans } from '@platform/lingui-solid-client/macro';
import type { OauthProviderId } from '@platform/sign-in-shared/sign-in-method';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { SignInMethods } from '@platform/ui-semantic-client/semantic-field';
import {
  PasskeyChoices,
  type PasskeyWays,
} from '@product/auth-passkey-client/passkey-method-row';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { useEmailSignIn } from './sign-in-capabilities-context';

function signInMethodTestId(provider: OauthProviderId): string {
  return provider === 'apple'
    ? Handles.authMethodApple
    : Handles.authMethodGoogle;
}

export function SignInModalBody(props: {
  methodsLoading?: boolean | undefined;
  /** Enabled sign-in methods, in display order. */
  providers: readonly OauthProviderId[];
  signInUnavailableReason: string | null;
  onPress: (provider: OauthProviderId) => void;
  onContinueWithEmail: () => void;
  passkeys: PasskeyWays | null;
}): JSX.Element {
  const email = useEmailSignIn(() => props.onContinueWithEmail());
  const passkey = () => {
    const ways = props.passkeys;
    return ways === null ? undefined : () => <PasskeyChoices ways={ways} />;
  };
  return (
    <>
      <SignInMethods
        purpose="authenticate"
        checking={props.methodsLoading === true}
        providers={props.providers}
        email={email()}
        onSelect={props.onPress}
        unavailableReason={props.signInUnavailableReason}
        benefit={
          <Trans>
            Play on any device with your username, friends and progress. Your
            guest progress is kept the first time you sign in.
          </Trans>
        }
        passkey={passkey()}
        testId={signInMethodTestId}
      />
      <Show when={props.passkeys === null}>
        <Narrative
          purpose="annotation"
          dataSet={{ testid: Handles.authPasskeyElsewhere }}
        >
          <Trans>
            Passkeys don't work here. If yours opens your account, sign in on
            our website and connect Google there first.
          </Trans>
        </Narrative>
      </Show>
    </>
  );
}
