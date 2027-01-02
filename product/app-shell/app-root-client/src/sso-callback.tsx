import { useClock } from '@platform/clock-client/solid';
import type { AuthClientPort } from '@platform/sign-in-shared/auth-client-port';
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

// The sign-in clears the stored return address and remounts this screen before
// the first navigation lands, so the address is kept with the callback it is for.
const returns = new WeakMap<
  AuthClientPort,
  { readonly callback: string | undefined; readonly target: string }
>();

export default function SsoCallbackRoute(): JSX.Element {
  const env = useOptionalClientEnv();
  const router = useRouter();
  const port = useAuthClientPort();
  const clock = useClock();
  onSettled(() => {
    const raw = env?.secureStorage.peekValue(SIGN_IN_PENDING_KEY) ?? null;
    const current = router.currentHref?.();
    const callbackHref =
      current !== undefined && env !== undefined
        ? new URL(current, env.origin()).href
        : undefined;
    const kept = returns.get(port);
    const target =
      kept !== undefined && kept.callback === callbackHref
        ? kept.target
        : signInReturnHrefFromPending(
            parseSignInPending(raw, () => clock.now())
          );
    returns.set(port, { callback: callbackHref, target });
    void (port.completeHostedAuthRedirect?.(callbackHref) ?? Promise.resolve())
      .catch(() => undefined)
      .then(() => router.replace(target));
  });

  return <SsoCallbackScreenView />;
}
