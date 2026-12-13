import { Handles } from '@libs/test-ids-shared-ts/handles';
import type { OauthProviderId } from '@pkgs/auth-root-shared-ts/sign-in-method';
import { SignInMethods } from '@pkgs/ui-semantic-client-ts/semantic-field';
import type { JSX } from '@solidjs/web';
import { useEmailSignIn } from './sign-in-capabilities-context';
export function signInMethodTestId(provider: OauthProviderId): string {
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
      testId={signInMethodTestId}
    />
  );
}
