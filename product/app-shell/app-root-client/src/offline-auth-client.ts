import { present } from '@platform/assert-shared/present';
import { HttpNetworkError } from '@platform/http-client-shared/http-network-error';
import type { AuthClientPort } from '@platform/sign-in-shared/auth-client-port';
import type { AuthSessionStore } from '@platform/sign-in-shared/auth-session-state';
import type { PasskeyClient } from '@platform/sign-in-shared/passkey-client';
import { sharePendingSignupUsername } from '@product/auth-shared/pending-signup-username';
import type { OfflineNetworkController } from './offline-network-controller';
import { offlineNetworkError } from './offline-network-http';

function offlineSession(
  offline: OfflineNetworkController,
  inner: AuthSessionStore
): AuthSessionStore {
  return {
    getSnapshot: inner.getSnapshot,
    subscribe: inner.subscribe,
    refresh: () =>
      offline.isOffline()
        ? Promise.reject(offlineNetworkError())
        : inner.refresh(),
  };
}

type RequireOnline = <T>(work: () => Promise<T>) => Promise<T>;

function onlinePasskeys(
  inner: PasskeyClient,
  requireOnline: RequireOnline
): PasskeyClient {
  return {
    unsavedRecoveryCode: inner.unsavedRecoveryCode,
    createAccount: (label) => requireOnline(() => inner.createAccount(label)),
    signIn: () => requireOnline(() => inner.signIn()),
    connect: (label) => requireOnline(() => inner.connect(label)),
    recover: (code) => requireOnline(() => inner.recover(code)),
    renewRecoveryCode: () => requireOnline(() => inner.renewRecoveryCode()),
  };
}

export function createOfflineAuthClient(
  offline: OfflineNetworkController,
  inner: AuthClientPort,
  canConnect: () => boolean | Promise<boolean>,
  waitUntilConnectable: () => Promise<void>
): AuthClientPort {
  const requireOnline = async <T>(work: () => Promise<T>): Promise<T> => {
    if (offline.isOffline()) throw offlineNetworkError();
    const able = canConnect();
    if (!(typeof able === 'boolean' ? able : await able))
      throw new HttpNetworkError(
        'This choice needs a connection. Work online or wait for the connection to return.'
      );
    return await work();
  };
  const client: AuthClientPort = {
    provider: inner.provider,
    session: offlineSession(offline, inner.session),
    signIn: (provider, options) =>
      requireOnline(() => inner.signIn(provider, options)),
    requestEmailLink: (email, options) =>
      requireOnline(() => inner.requestEmailLink(email, options)),
    signInWithEmailLink: (link) =>
      requireOnline(() => inner.signInWithEmailLink(link)),
    ...(inner.passkeys === undefined
      ? {}
      : { passkeys: onlinePasskeys(inner.passkeys, requireOnline) }),
    signOut: () => inner.signOut(),
    signOutEverywhere: () => requireOnline(() => inner.signOutEverywhere()),
    listIdentities: () => requireOnline(() => inner.listIdentities()),
    prepareLink: () => requireOnline(() => inner.prepareLink()),
    linkProvider: (provider) =>
      requireOnline(() => inner.linkProvider(provider)),
    unlinkProvider: (provider) =>
      requireOnline(() => inner.unlinkProvider(provider)),
    createSeparateAccount: (token) =>
      requireOnline(() => inner.createSeparateAccount(token)),
    getFreshToken: (options) => {
      if (offline.isOffline() && options?.skipCache === true) {
        return Promise.reject(offlineNetworkError());
      }
      return inner.getFreshToken(options);
    },
    ...(inner.completeHostedAuthRedirect === undefined
      ? {}
      : {
          completeHostedAuthRedirect: async (href) => {
            if (offline.isOffline()) throw offlineNetworkError();
            if (!(await canConnect()))
              await waitUntilConnectable().catch(() => undefined);
            return await present(
              inner.completeHostedAuthRedirect,
              'inner.completeHostedAuthRedirect'
            )(href);
          },
        }),
  };
  sharePendingSignupUsername(client, inner);
  return client;
}
