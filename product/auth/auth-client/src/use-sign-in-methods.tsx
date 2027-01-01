import { useTimers } from '@platform/clock-client/solid';
import {
  createSteadyEffect,
  createSteadySignal,
} from '@platform/clock-client/steady';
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
  const enabled = [
    ...(capabilities.google ? (['google'] as const) : []),
    ...(capabilities.apple ? (['apple'] as const) : []),
  ];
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
  const { status } = useSyncEngine();
  const capabilities = useSignInCapabilities();
  const firstSyncFailed = useFirstSyncFailed();
  const accountMissing = createMemo(
    () => signedIn() && !linked.isLoading() && !linked.accountArrived()
  );
  const overdue = useOverdue(accountMissing);
  const syncFailed = () =>
    firstSyncFailed() ||
    (accountMissing() && (status().lastError !== null || overdue()));
  const arriving = () =>
    linked.isLoading() ||
    ((accountMissing() || !capabilities.ready) && !syncFailed());
  return { arriving, syncFailed };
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
    connectPasskey: () =>
      explainingAuthFailure(i18n(), async () => {
        await passkeys?.attempt({ purpose: 'connect', name: label() });
      }),
    renewRecoveryCode: () =>
      explainingAuthFailure(i18n(), async () => {
        await passkeys?.attempt({ purpose: 'renew-code' });
      }),
  };
}

function useMethodsRefresh(signedIn: Accessor<boolean>): () => Promise<void> {
  const active = useScreenActive();
  const sync = useSyncEngine();
  const refresh = useIdentityRefresh();
  const [revision, setRevision] = createSignal(0);
  createSteadyEffect(
    () => ({
      ready:
        active() &&
        sync.paintReady() &&
        sync.status().online &&
        sync.status().hasSynced,
      signedIn: signedIn(),
      revision: revision(),
    }),
    ({ ready, signedIn }, previous) => {
      if (!ready || !signedIn || (previous?.ready && !previous.signedIn))
        return;
      const methods = sync.subscribeQuery(
        'ownExternalAccounts',
        {},
        { asksAgain: true }
      );
      return () => methods.unsubscribe();
    }
  );
  return async () => {
    await refresh();
    setRevision((last) => last + 1);
  };
}

export function useSignInMethods(signedIn: Accessor<boolean>): SignInMethods {
  const { i18n } = useLingui();
  const capabilities = useSignInCapabilities();
  useServerSignInMethods(() => true);
  const port = useAuthClientPort();
  const passkeys = usePasskeyUpkeep();
  const linked = useLinkedIdentities();
  const { arriving, syncFailed } = useMethodsArrival(signedIn, linked);
  const refresh = useMethodsRefresh(signedIn);
  const log = useLogger('auth-unlink');
  const [removing, setRemoving] = createSignal<SignInMethodId | null>(null);
  const providers = createMemo<readonly OauthProviderId[]>(() =>
    signInProviderOptions(capabilities, linked.identities())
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
    await refresh();
  };
  const view = createMemo(
    (): SignInMethodsView => ({
      status: arriving() ? 'loading' : 'ready',
      syncFailed: syncFailed(),
      identities: linked.identities(),
      providers: providers(),
      passkeysOffered: port.passkeys !== undefined,
    })
  );
  return {
    view,
    removing,
    connect: (provider) =>
      explainingAuthFailure(i18n(), () => port.linkProvider(provider)),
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
