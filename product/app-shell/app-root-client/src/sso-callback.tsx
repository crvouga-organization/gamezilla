import { useClock } from '@platform/clock-client/solid';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { useOptionalClientEnv } from '@product/app-env-client/client-env-context';
import { useAuthClientPort } from '@product/auth-client/auth-client-provider';
import { SIGN_IN_PENDING_KEY } from '@product/auth-shared/auth-storage-keys';
import {
  parseSignInPending,
  signInReturnHrefFromPending,
} from '@product/auth-shared/sign-in-pending-parse';
import type { JSX } from '@solidjs/web';
import { onSettled } from 'solid-js';
import { SsoCallbackScreenView } from './sso-callback-screen-view';

export default function SsoCallbackRoute(): JSX.Element {
  const env = useOptionalClientEnv();
  const router = useRouter();
  const port = useAuthClientPort();
  const clock = useClock();
  onSettled(() => {
    const raw = env?.secureStorage.peekValue(SIGN_IN_PENDING_KEY) ?? null;
    const target = signInReturnHrefFromPending(
      parseSignInPending(raw, () => clock.now())
    );
    const current = router.currentHref?.();
    const callbackHref =
      current !== undefined && env !== undefined
        ? new URL(current, env.origin()).href
        : undefined;
    void (port.completeHostedAuthRedirect?.(callbackHref) ?? Promise.resolve())
      .catch(() => undefined)
      .then(() => router.replace(target));
  });

  return <SsoCallbackScreenView />;
}
