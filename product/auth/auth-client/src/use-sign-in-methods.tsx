import { useTimers } from '@platform/clock-client/solid';
import {
  createSteadyEffect,
  createSteadyMemo,
  createSteadySignal,
} from '@platform/clock-client/steady';
import { HttpNetworkError } from '@platform/http-client-shared/http-network-error';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { useLogger } from '@platform/logger-client/solid';
import type {
  OauthProviderId,
  SignInMethodId,
} from '@platform/sign-in-shared/sign-in-method';
import { isOauthProviderId } from '@platform/sign-in-shared/sign-in-method';
import { useScreenActive } from '@platform/solid-context-client/screen-activity';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { usePasskeyLabel } from '@product/auth-passkey-client/passkey-label-context';
import { type Accessor, createMemo, createSignal } from 'solid-js';
import { useAuthClientPort } from './auth-client-provider';
import { explainingAuthFailure } from './auth-flow-messages';
import type { SignInCapabilities } from './sign-in-capabilities-context';
import {
  useServerSignInMethods,
  useSignInCapabilities,
} from './sign-in-capabilities-context';
import type { SignInMethodsView } from './sign-in-methods-section';
import { useMyId } from './use-current-user';
import { useFirstSyncFailed } from './use-first-sync-failed';
import { useFreshAuthToken } from './use-fresh-auth-token';
import { useIdentityRefresh } from './use-identity-refresh';
import type { LinkedIdentities, LinkedIdentity } from './use-linked-identities';
import { useLinkedIdentities } from './use-linked-identities';

const ACCOUNT_WAIT_MS = 10_000;

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

function signInProviderOptions(
  capabilities: SignInCapabilities,
  identities: readonly LinkedIdentity[]
): readonly OauthProviderId[] {
  const enabled: OauthProviderId[] = [];
  if (capabilities.ready && capabilities.google) enabled.push('google');
  if (capabilities.ready && capabilities.apple) enabled.push('apple');
  const extra = identities
    .map((row) => row.provider)
    .filter(isOauthProviderId)
    .filter((provider) => !enabled.includes(provider));
  return [...enabled, ...extra];
}

function useOverdue(waiting: Accessor<boolean>): Accessor<boolean> {
  const timers = useTimers();
  const [overdue, setOverdue] = createSteadySignal(waiting, () => false);
  createSteadyEffect(waiting, (isWaiting) => {
    if (!isWaiting) return;
    const timer = timers.setTimeout(() => setOverdue(true), ACCOUNT_WAIT_MS);
    return () => timers.clearTimeout(timer);
  });
  return overdue;
}

function useMethodsArrival(
  signedIn: Accessor<boolean>,
  linked: LinkedIdentities
) {
  const port = useAuthClientPort();
  const active = useScreenActive();
  const account = useMyId();
  const token = useFreshAuthToken();
  const { status } = useSyncEngine();
  const capabilities = useSignInCapabilities();
  const firstSyncFailed = useFirstSyncFailed();
  const source = createSteadyMemo(() => ({
    account: signedIn() && active() ? account() : '',
    session: token(),
    online: status().online,
    lastError: status().lastError,
    identities: linked.identities(),
  }));
  const [checked, setChecked] = createSteadySignal(
    source,
    (): readonly LinkedIdentity[] | null => null
  );
  const refresh = async () => {
    const before = source();
    if (!before.account || !before.session)
      throw new Error('No active account');
    if (!before.online) throw new HttpNetworkError('Offline');
    if (!capabilities.ready) capabilities.askServer?.();
    const identities = await port.listIdentities();
    if (source() !== before) throw new Error('Account changed while checking');
    setChecked(identities);
  };
  const missing = () =>
    signedIn() && !linked.isLoading() && !linked.accountArrived();
  const overdue = useOverdue(
    () => signedIn() && (missing() || !capabilities.ready)
  );
  const syncFailed = () =>
    checked() === null &&
    (firstSyncFailed() ||
      (signedIn() &&
        (!status().online || status().lastError !== null || overdue())));
  const arriving = () =>
    checked() === null &&
    (linked.isLoading() ||
      ((missing() || !capabilities.ready) && !syncFailed()));
  return {
    arriving,
    syncFailed,
    refresh,
    identities: () => checked() ?? linked.identities(),
  };
}

export type SignInMethods = {
  readonly view: Accessor<SignInMethodsView>;
  readonly removing: Accessor<SignInMethodId | null>;
  readonly connect: (provider: OauthProviderId) => Promise<void>;
  readonly remove: (method: SignInMethodId) => void;
  readonly connectPasskey: () => Promise<void>;
  readonly renewRecoveryCode: () => Promise<void>;
  readonly cancelRemove: () => void;
  readonly confirmRemove: () => Promise<void>;
  readonly refresh: () => Promise<void>;
};

function usePasskeyUpkeep(): Pick<
  SignInMethods,
  'connectPasskey' | 'renewRecoveryCode'
> {
  const { i18n } = useLingui();
  const { passkeys } = useAuthClientPort();
  const label = usePasskeyLabel(useMyId());
  return {
    connectPasskey: async () => {
      await passkeys?.attempt({ purpose: 'connect', name: label() });
    },
    renewRecoveryCode: () =>
      explainingAuthFailure(i18n(), async () => {
        await passkeys?.attempt({ purpose: 'renew-code' });
      }),
  };
}

export function useSignInMethods(signedIn: Accessor<boolean>): SignInMethods {
  const { i18n } = useLingui();
  const capabilities = useSignInCapabilities();
  useServerSignInMethods(() => true);
  const port = useAuthClientPort();
  const passkeys = usePasskeyUpkeep();
  const linked = useLinkedIdentities();
  const { arriving, syncFailed, identities, refresh } = useMethodsArrival(
    signedIn,
    linked
  );
  const refreshAfterUnlink = useIdentityRefresh();
  const log = useLogger('auth-unlink');
  const [removing, setRemoving] = createSignal<SignInMethodId | null>(null);
  const providers = createMemo<readonly OauthProviderId[]>(() =>
    signInProviderOptions(capabilities, identities())
  );
  createSteadyEffect(
    () => signedIn(),
    (isSignedIn) => {
      if (isSignedIn) void port.prepareLink().catch(() => undefined);
    }
  );
  const unlink = async (): Promise<void> => {
    const provider = removing();
    if (provider === null) return;
    await explainingAuthFailure(i18n(), () => port.unlinkProvider(provider));
    await refreshAfterUnlink();
  };
  const view = createMemo(
    (): SignInMethodsView => ({
      status: arriving() ? 'loading' : 'ready',
      syncFailed: syncFailed(),
      identities: identities(),
      providers: providers(),
      passkeysOffered: port.passkeys !== undefined,
    })
  );
  return {
    view,
    removing,
    connect: (provider) => port.linkProvider(provider),
    remove: setRemoving,
    ...passkeys,
    cancelRemove: () => setRemoving(null),
    confirmRemove: async () => {
      try {
        await unlink();
      } catch (error) {
        log.warn('unlink failed', { error: asError(error).message });
        throw error;
      }
    },
    refresh,
  };
}
