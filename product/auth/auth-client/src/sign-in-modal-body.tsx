import { Handles } from '@product/test-ids-shared/handles';
import type { OauthProviderId } from '@platform/sign-in-shared/sign-in-method';
import { Trans } from '@platform/lingui-solid-client/macro';
import { SignInMethods } from '@platform/ui-semantic-client/semantic-field';
import type { JSX } from '@solidjs/web';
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
}): JSX.Element {
  const email = useEmailSignIn(() => props.onContinueWithEmail());
  return (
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
      testId={signInMethodTestId}
    />
  );
}
