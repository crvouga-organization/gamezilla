import type { Clock, Timers } from '@platform/clock-shared/types';
import type { HttpFetch } from '@platform/http-client-shared/types';
import { AuthFlowError } from '@platform/sign-in-client/auth-flow-error';
import type { BearerTokenStore } from '@platform/sign-in-inhouse-shared/bearer-token-store';
import type {
  OpenAuthSession,
  OpenAuthSessionResult,
  SignInOptions,
} from '@platform/sign-in-shared/auth-client-port';
import { AUTH_ERROR } from '@platform/sign-in-shared/auth-error-code';
import type { AuthSessionStore } from '@platform/sign-in-shared/auth-session-state';
import type { PasskeyAttempt } from '@platform/sign-in-shared/passkey-client';
import type { OauthProviderId } from '@platform/sign-in-shared/sign-in-method';
import {
  AUTH_NETWORK_ERROR,
  AUTH_SSO_POPUP_BLOCKED_ERROR,
  apiUrl,
  buildOauthLaunchUrl,
  isPopupBlockedError,
  postJson,
  sessionBodyOf,
} from './auth-client-http';
import type { CallbackOutcome } from './auth-errors';
import { readCallbackOutcome } from './auth-errors';

export type AuthClientAdapterConfig = {
  readonly baseURL: string;
  readonly clock: Clock;
  readonly timers: Timers;
  readonly fetch: HttpFetch;
  readonly bearerStore: BearerTokenStore;
  readonly openAuthSession?: OpenAuthSession;
  readonly callbackUrl: string;
  readonly loadPasskeys?: LoadPasskeys | undefined;
};

export type AttemptPasskey = (
  args: { readonly ctx: SignInCtx; readonly keep: (code: string) => void },
  asked: PasskeyAttempt
) => Promise<void>;

export type LoadPasskeys = () => Promise<AttemptPasskey>;

export type SignInCtx = {
  readonly config: AuthClientAdapterConfig;
  readonly bearerStore: BearerTokenStore;
  readonly callbackUrl: string;
  readonly session: AuthSessionStore;
};

const FAILURE_DETAIL_MAX_CHARS = 200;

function failureDetailOf(text: string): string {
  const trimmed = text.trim();
  return trimmed.length > FAILURE_DETAIL_MAX_CHARS
    ? `${trimmed.slice(0, FAILURE_DETAIL_MAX_CHARS)}…`
    : trimmed;
}

async function signInHttpFailureMessage(res: Response): Promise<string> {
  const detail = await res.text().then(failureDetailOf, () => '');
  if (detail.length > 0) {
    return `${AUTH_NETWORK_ERROR} (${String(res.status)}: ${detail})`;
  }
  return `${AUTH_NETWORK_ERROR} (${String(res.status)})`;
}

export async function persistSessionFromResponse(
  ctx: SignInCtx,
  res: Response
): Promise<void> {
  ctx.bearerStore.captureFromResponse(res);
  if (!res.ok) {
    throw new Error(await signInHttpFailureMessage(res));
  }
  const { token } = sessionBodyOf(await res.json());
  if (token !== undefined && token.length > 0) {
    await ctx.bearerStore.write(token);
  }
  await ctx.session.refresh();
}

export async function exchangeCode(
  ctx: SignInCtx,
  code: string
): Promise<void> {
  const res = await postJson(
    ctx.config.fetch,
    apiUrl(ctx.config.baseURL, '/auth/session'),
    { code }
  );
  await persistSessionFromResponse(ctx, res);
}

export async function retireReplacedSession(
  ctx: SignInCtx,
  previous: string | null
): Promise<void> {
  if (previous === null || previous === (await ctx.bearerStore.read())) return;
  await postJson(
    ctx.config.fetch,
    apiUrl(ctx.config.baseURL, '/auth/sign-out'),
    {},
    previous
  );
}

function blockedAware(err: unknown): never {
  if (isPopupBlockedError(err)) throw new Error(AUTH_SSO_POPUP_BLOCKED_ERROR);
  throw err;
}

export async function runOauthSession(
  ctx: SignInCtx,
  launchUrl: string,
  beforeWait: () => Promise<void> = async () => undefined
): Promise<CallbackOutcome> {
  const open = ctx.config.openAuthSession;
  if (open === undefined) {
    throw new Error('openAuthSession is required for OAuth sign-in');
  }
  let sessionPromise: Promise<OpenAuthSessionResult>;
  try {
    sessionPromise = open(launchUrl, ctx.callbackUrl);
  } catch (err) {
    return blockedAware(err);
  }
  await beforeWait();
  let result: OpenAuthSessionResult;
  try {
    result = await sessionPromise;
  } catch (err) {
    return blockedAware(err);
  }
  if (result.type === 'locked') throw new Error(AUTH_SSO_POPUP_BLOCKED_ERROR);
  if (result.type !== 'success' || result.url == null) return { kind: 'none' };
  return readCallbackOutcome(result.url);
}

export function codeOrThrow(outcome: CallbackOutcome): string {
  if (outcome.kind === 'code') return outcome.code;
  if (outcome.kind === 'none') throw new AuthFlowError(AUTH_ERROR.cancelled);
  throw outcome.error;
}

export async function signInOauth(
  ctx: SignInCtx,
  provider: OauthProviderId,
  options: SignInOptions = {}
): Promise<void> {
  const launchUrl = buildOauthLaunchUrl({
    baseURL: ctx.config.baseURL,
    provider,
    callbackUrl: ctx.callbackUrl,
    pendingLink: options.pendingLink,
  });
  const outcome = await runOauthSession(ctx, launchUrl, () =>
    ctx.bearerStore.clear()
  );
  await exchangeCode(ctx, codeOrThrow(outcome));
}
