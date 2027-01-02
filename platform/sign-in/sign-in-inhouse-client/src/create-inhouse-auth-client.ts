import { deferredModule } from '@platform/async-shared/deferred';
import type { Timers } from '@platform/clock-shared/types';
import type { HttpFetch } from '@platform/http-client-shared/types';
import type { BearerTokenStore } from '@platform/sign-in-inhouse-shared/bearer-token-store';
import { IDP_PROVIDER_LABEL } from '@platform/sign-in-inhouse-shared/identity-providers';
import type {
  AuthClientPort,
  GetFreshTokenOptions,
} from '@platform/sign-in-shared/auth-client-port';
import type {
  AuthSessionState,
  AuthSessionStore,
} from '@platform/sign-in-shared/auth-session-state';
import { AUTH_SESSION_INITIAL } from '@platform/sign-in-shared/auth-session-state';
import { apiUrl, sessionBodyOf, toVerified } from './auth-client-http';
import type { LinkingOps } from './auth-client-linking';
import type { AuthClientAdapterConfig, SignInCtx } from './auth-client-oauth';
import {
  codeOrThrow,
  exchangeCode,
  retireReplacedSession,
  signInOauth,
} from './auth-client-oauth';
import { emailLinkTokenIn, readCallbackOutcome } from './auth-errors';
import { createPasskeyClient } from './passkey-client';
import {
  createSignOutRevocations,
  SIGN_OUT_UNCONFIRMED_ERROR,
  type SignOutRevocations,
} from './sign-out-revocations';
import { watchedValue } from './watched-value';

const LINKING = deferredModule(() => import('./auth-client-linking'));
const EMAIL_LINKS = deferredModule(() => import('./email-link-auth-client'));

const SESSION_CAPTURE_RESUME_MS = 500;

function isSessionRefused(status: number): boolean {
  return status === 401 || status === 403;
}

async function loadSessionState(
  args: {
    readonly fetch: HttpFetch;
    readonly baseURL: string;
  },
  token: string | null
): Promise<AuthSessionState | { readonly refusal: number }> {
  if (token === null) {
    return { session: null, isHydrated: true, error: null };
  }
  try {
    const res = await args.fetch(apiUrl(args.baseURL, '/auth/session'), {
      method: 'GET',
      headers: { authorization: `Bearer ${token}` },
    });
    if (isSessionRefused(res.status)) return { refusal: res.status };
    if (!res.ok)
      throw new Error(`Session check failed (${String(res.status)})`);
    const session = toVerified(sessionBodyOf(await res.json()));
    if (!session?.externalUserId.trim()) {
      throw new Error('Session check returned no user');
    }
    return { session, isHydrated: true, error: null };
  } catch (err) {
    return {
      session: null,
      isHydrated: true,
      error: err instanceof Error ? err : new Error(String(err)),
    };
  }
}

type InhouseSessionStore = AuthSessionStore & {
  reset(error: Error | null): void;
};

function createAuthSessionStore(args: {
  readonly fetch: HttpFetch;
  readonly baseURL: string;
  readonly bearerStore: BearerTokenStore;
  readonly beforeRefresh: () => Promise<void>;
}): InhouseSessionStore {
  const { getSnapshot, subscribe, publish } =
    watchedValue<AuthSessionState>(AUTH_SESSION_INITIAL);
  let generation = 0;
  let verifiedToken: string | null = null;
  return {
    reset(error) {
      generation += 1;
      verifiedToken = null;
      publish({ session: null, isHydrated: true, error });
    },
    getSnapshot,
    subscribe,
    async refresh() {
      await args.beforeRefresh();
      generation += 1;
      const mine = generation;
      const token = await args.bearerStore.read();
      const next = await loadSessionState(args, token);
      if (mine !== generation || args.bearerStore.peek() !== token) return;
      if ('refusal' in next) {
        await clearBearerOnUnauthorizedSession(args.bearerStore, next.refusal);
        if (mine === generation && args.bearerStore.peek() === null) {
          verifiedToken = null;
          publish({ session: null, isHydrated: true, error: null });
        }
        return;
      }
      if (next.error !== null && token !== null && token === verifiedToken)
        return;
      verifiedToken = next.session === null ? null : token;
      publish(next);
    },
  };
}

export async function clearBearerOnUnauthorizedSession(
  bearerStore: BearerTokenStore,
  status: number
): Promise<void> {
  if (isSessionRefused(status)) {
    await bearerStore.clear();
  }
}

function createSignOut(args: {
  readonly bearerStore: BearerTokenStore;
  readonly session: InhouseSessionStore;
  readonly revocations: SignOutRevocations;
  readonly timers: Timers;
  readonly linkingOps: () => Promise<LinkingOps>;
}): Pick<AuthClientPort, 'signOut' | 'signOutEverywhere'> {
  const { bearerStore, session, revocations, timers } = args;
  let generation = 0;
  const clearLocal = async (token: string | null): Promise<void> => {
    if (bearerStore.peek() !== token) return;
    const mine = ++generation;
    bearerStore.setSuppressCapture(true);
    timers.setTimeout(() => {
      if (mine === generation) bearerStore.setSuppressCapture(false);
    }, SESSION_CAPTURE_RESUME_MS);
    await bearerStore.clear();
    if (mine === generation && bearerStore.peek() === null) session.reset(null);
  };
  return {
    async signOut() {
      const token = await bearerStore.read();
      if (token !== null) await bearerStore.holdRevocation(token);
      await clearLocal(token);
      await revocations.flush();
      if (
        token !== null &&
        (await bearerStore.pendingRevocations()).includes(token)
      ) {
        throw new Error(SIGN_OUT_UNCONFIRMED_ERROR);
      }
    },
    async signOutEverywhere() {
      const token = await bearerStore.read();
      const linking = await args.linkingOps();
      if (bearerStore.peek() !== token) return;
      await linking.signOutEverywhere();
      await clearLocal(token);
    },
  };
}

async function signInWithEmailLink(
  ctx: SignInCtx,
  link: string
): Promise<void> {
  await (await EMAIL_LINKS.load()).signInWithEmailLink(ctx, link);
}

async function completeRedirect(ctx: SignInCtx, href: string): Promise<void> {
  if (emailLinkTokenIn(href) !== null) {
    await signInWithEmailLink(ctx, href);
    return;
  }
  const code = codeOrThrow(readCallbackOutcome(href));
  const previous = await ctx.bearerStore.read();
  await exchangeCode(ctx, code);
  await retireReplacedSession(ctx, previous);
}

async function completeHostedRedirect(
  ctx: SignInCtx,
  session: InhouseSessionStore,
  target: string
): Promise<void> {
  try {
    await completeRedirect(ctx, target);
  } catch (err) {
    const error = err instanceof Error ? err : new Error(String(err));
    if ((await ctx.bearerStore.read()) === null) session.reset(error);
    else await session.refresh();
    throw error;
  }
}

/**
 * Signing in remounts the app, and with it the callback screen, while the
 * address still holds the code. The code works once, so both wait for one answer.
 */
function createHostedRedirects(
  ctx: SignInCtx,
  session: InhouseSessionStore
): (href?: string) => Promise<void> {
  const answers = new Map<string, Promise<void>>();
  return async (href) => {
    const target =
      href ??
      (typeof globalThis.location !== 'undefined'
        ? globalThis.location.href
        : undefined);
    if (target === undefined) return;
    const answer =
      answers.get(target) ?? completeHostedRedirect(ctx, session, target);
    answers.set(target, answer);
    try {
      await answer;
    } catch (error) {
      answers.delete(target);
      throw error;
    }
  };
}

function lazyLinkingOps(ctx: SignInCtx): () => Promise<LinkingOps> {
  let linking: LinkingOps | undefined;
  return async () => {
    const { createLinkingOps } = await LINKING.load();
    return (linking ??= createLinkingOps(ctx, ctx.config.clock));
  };
}

export function createInhouseAuthClient(
  config: AuthClientAdapterConfig
): AuthClientPort {
  const { bearerStore, callbackUrl } = config;
  const revocations = createSignOutRevocations({
    fetch: config.fetch,
    baseURL: config.baseURL,
    timers: config.timers,
    bearerStore,
  });
  const session = createAuthSessionStore({
    fetch: config.fetch,
    baseURL: config.baseURL,
    bearerStore,
    beforeRefresh: () => revocations.flush(),
  });
  void revocations.flush();
  const ctx: SignInCtx = { config, bearerStore, callbackUrl, session };
  const linkingOps = lazyLinkingOps(ctx);
  const signOut = createSignOut({
    bearerStore,
    session,
    revocations,
    timers: config.timers,
    linkingOps,
  });

  return {
    provider: IDP_PROVIDER_LABEL,
    session,
    passkeys:
      config.loadPasskeys && createPasskeyClient(ctx, config.loadPasskeys),
    requestEmailLink: async (email, options) =>
      (await EMAIL_LINKS.load()).requestEmailLink(ctx, email, options),
    signInWithEmailLink: (link) => signInWithEmailLink(ctx, link),
    async signIn(provider, options) {
      await signInOauth(ctx, provider, options);
    },
    ...signOut,
    listIdentities: async () => (await linkingOps()).listIdentities(),
    prepareLink: async () => (await linkingOps()).prepareLink(),
    linkProvider: async (provider) =>
      (await linkingOps()).linkProvider(provider),
    unlinkProvider: async (provider) =>
      (await linkingOps()).unlinkProvider(provider),
    createSeparateAccount: async (pendingLinkToken) =>
      (await linkingOps()).createSeparateAccount(pendingLinkToken),
    async getFreshToken(options?: GetFreshTokenOptions) {
      if (options?.skipCache === true) await session.refresh();
      return bearerStore.read();
    },
    completeHostedAuthRedirect: createHostedRedirects(ctx, session),
  };
}
