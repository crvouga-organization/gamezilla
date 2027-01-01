import { useSyncEngineInstance } from '@platform/sync-engine-client/sync-engine-context';
import { useClientConfig } from '@product/app-config-client/use-client-config';
import { useClientEnv } from '@product/app-env-client/client-env-context';
import { resolveSignInCapabilitiesReady } from '@product/app-root-shared/resolve-sign-in-capabilities-ready';
import { SignInCapabilitiesProvider } from '@product/auth-client/sign-in-capabilities-context';
import type { JSX } from '@solidjs/web';

/**
 * Bridges synced `client_config` into auth sign-in method gating. Must render
 * under the identity-scoped sync engine (`useClientConfig` reads local
 * SQLite) and above `AuthModalsProvider`.
 *
 * Email is the exception: it is the device's own capability (`ClientEnv`),
 * never synced config, so no server can offer it to a person.
 */
export function AppSignInCapabilities(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const clientConfig = useClientConfig();
  const env = useClientEnv();
  const engine = useSyncEngineInstance();
  const reachServer = (): void => {
    env.serverDemand?.need('sign-in');
    void engine.shareWaitingChanges?.();
  };
  return (
    <SignInCapabilitiesProvider
      value={{
        get google() {
          return clientConfig.config().google_enabled;
        },
        get apple() {
          return clientConfig.config().apple_enabled;
        },
        email: env.emailSignIn === true,
        get ready() {
          return resolveSignInCapabilitiesReady({
            isLoading: clientConfig.isLoading(),
            methodsKnown:
              clientConfig.config().google_enabled ||
              clientConfig.config().apple_enabled,
            configRowCount: clientConfig.rows().length,
          });
        },
        askServer: reachServer,
        copyAccountLink: () =>
          env.clipboard.writeText(new URL('/more/account', env.origin()).href),
      }}
    >
      {props.children}
    </SignInCapabilitiesProvider>
  );
}
