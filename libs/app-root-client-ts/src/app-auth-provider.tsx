import {
  useClientEnv,
  useSyncEnginePool,
} from '@libs/app-env-client-ts/client-env-context';
import { AuthBridge } from '@libs/auth-client-ts/auth-bridge';
import { AuthClientProvider } from '@libs/auth-client-ts/auth-client-provider';
import type { JSX } from '@solidjs/web';
import { LocalIdentityProvider } from './identity-context';

export function AppAuthProvider(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const env = useClientEnv();
  const pool = useSyncEnginePool();
  const engineOf = (accountId: string) =>
    pool.peekReady(env.resolveDatabaseName({ userId: accountId }));
  const countUnshared = async (accountId: string): Promise<number | null> =>
    engineOf(accountId)?.pendingMutationCount() ?? null;
  const forgetUnshared = async (accountId: string): Promise<void> => {
    await engineOf(accountId)?.clearLocalData({ reason: 'signed-out' });
  };
  return (
    <AuthClientProvider port={env.createAuthClient(env.server)}>
      <AuthBridge countUnshared={countUnshared} forgetUnshared={forgetUnshared}>
        <LocalIdentityProvider>{props.children}</LocalIdentityProvider>
      </AuthBridge>
    </AuthClientProvider>
  );
}
