import {
  useClientEnv,
  useSyncEnginePool,
} from '@product/app-env-client/client-env-context';
import { AuthBridge } from '@product/auth-client/auth-bridge';
import { AuthClientProvider } from '@product/auth-client/auth-client-provider';
import type { JSX } from '@solidjs/web';
import { LocalIdentityProvider } from './identity-context';

export function AppAuthProvider(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const env = useClientEnv();
  const pool = useSyncEnginePool();
  const engineOf = (accountId: string) =>
    pool.peekReady(env.resolveDatabaseName({ userId: accountId }));
  const countUnshared = async (accountId: string): Promise<number | null> => {
    const engine = engineOf(accountId);
    await engine?.shareWaitingChanges?.();
    return engine?.pendingMutationCount() ?? null;
  };
  const forgetUnshared = async (accountId: string): Promise<void> => {
    await engineOf(accountId)?.clearLocalData({ reason: 'signed-out' });
  };
  return (
    <AuthClientProvider port={env.createAuthClient(env.server)}>
      <AuthBridge
        countUnshared={countUnshared}
        forgetUnshared={forgetUnshared}
        serverDemand={env.serverDemand}
        revocationChannel={env.directMessages}
      >
        <LocalIdentityProvider>{props.children}</LocalIdentityProvider>
      </AuthBridge>
    </AuthClientProvider>
  );
}
