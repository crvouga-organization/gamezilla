import { useTimers } from '@platform/clock-client/solid';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { useLogger } from '@platform/logger-client/solid';
import type {
  OauthProviderId,
  SignInMethodId,
} from '@platform/sign-in-shared/sign-in-method';
import { isOauthProviderId } from '@platform/sign-in-shared/sign-in-method';
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
} from 'solid-js';
import { useAuthClientPort } from './auth-client-provider';
import { explainingAuthFailure } from './auth-flow-messages';
import type { SignInCapabilities } from './sign-in-capabilities-context';
import { useSignInCapabilities } from './sign-in-capabilities-context';
import type { SignInMethodsView } from './sign-in-methods-section';
import { useFirstSyncFailed } from './use-first-sync-failed';
import { useIdentityRefresh } from './use-identity-refresh';
import type { LinkedIdentities, LinkedIdentity } from './use-linked-identities';
import { useLinkedIdentities } from './use-linked-identities';

const METHODS_ANSWER_WAIT_MS = 10_000;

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

type MethodsAnswer = 'known' | 'awaited' | 'overdue';

function useMethodsAnswer(
  signedIn: Accessor<boolean>,
  linked: LinkedIdentities
): Accessor<MethodsAnswer> {
  const timers = useTimers();
  const missing = createMemo(
    () => signedIn() && !linked.isLoading() && linked.identities().length === 0
  );
  const [overdue, setOverdue] = createSignal(() => {
    missing();
    return false;
  });
  createEffect(missing, (isMissing) => {
    if (!isMissing) return;
    const timer = timers.setTimeout(
      () => setOverdue(true),
      METHODS_ANSWER_WAIT_MS
    );
    return () => timers.clearTimeout(timer);
  });
  return () => {
    if (!missing()) return 'known';
    return overdue() ? 'overdue' : 'awaited';
  };
}

export type SignInMethods = {
  readonly view: Accessor<SignInMethodsView>;
  readonly removing: Accessor<SignInMethodId | null>;
  readonly connect: (provider: OauthProviderId) => Promise<void>;
  readonly remove: (method: SignInMethodId) => void;
  readonly cancelRemove: () => void;
  readonly confirmRemove: () => Promise<void>;
  readonly refresh: () => Promise<void>;
};

export function useSignInMethods(signedIn: Accessor<boolean>): SignInMethods {
  const { i18n } = useLingui();
  const capabilities = useSignInCapabilities();
  const port = useAuthClientPort();
  const linked = useLinkedIdentities();
  const firstSyncFailed = useFirstSyncFailed();
  const answer = useMethodsAnswer(signedIn, linked);
  const syncFailed = () => firstSyncFailed() || answer() === 'overdue';
  const refresh = useIdentityRefresh();
  const log = useLogger('auth-unlink');
  const [removing, setRemoving] = createSignal<SignInMethodId | null>(null);
  const providers = createMemo<readonly OauthProviderId[]>(() =>
    signInProviderOptions(capabilities, linked.identities())
  );
  createEffect(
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
  const arriving = () =>
    linked.isLoading() ||
    ((!capabilities.ready || answer() === 'awaited') && !syncFailed());
  const view = createMemo(
    (): SignInMethodsView => ({
      status: arriving() ? 'loading' : 'ready',
      syncFailed: syncFailed(),
      identities: linked.identities(),
      providers: providers(),
    })
  );
  return {
    view,
    removing,
    connect: (provider) =>
      explainingAuthFailure(i18n(), () => port.linkProvider(provider)),
    remove: setRemoving,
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
