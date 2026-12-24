import { AUTH_CALLBACK_PARAM } from '@platform/sign-in-inhouse-shared/auth-constants';
import { isTrustedCallbackUrl } from '@platform/sign-in-inhouse-shared/trusted-origins';
import type { AuthErrorCode } from '@platform/sign-in-shared/auth-error-code';
import { AUTH_ERROR } from '@platform/sign-in-shared/auth-error-code';
import type { OauthProviderId } from '@platform/sign-in-shared/sign-in-method';
import { isOauthProviderId } from '@platform/sign-in-shared/sign-in-method';
import type { Context } from 'hono';
import { repo } from './auth-route-handlers';
import type { AuthAppCtx } from './create-auth-app-types';
import { whileHoldingUser } from './held-user';
import type { LinkOutcome } from './identity-linker';
import { IdentityLinker } from './identity-linker';
import type { IdpRepository, OauthStateRow } from './idp-repository';
import { oauthCallbackResponse } from './oauth-callback-response';
import { PendingLinkRepository } from './pending-link-repository';
import type {
  OauthProviderAdapter,
  ProviderCallback,
} from './provider-identity';

function providerCallbackUri(
  baseURL: string,
  publicPathPrefix: string,
  provider: string
): string {
  const origin = baseURL.replace(/\/$/, '');
  const prefix = publicPathPrefix.replace(/\/$/, '');
  return `${origin}${prefix}/auth/callback/${provider}`;
}

function redirectUriOf(ctx: AuthAppCtx, provider: OauthProviderId): string {
  return providerCallbackUri(
    ctx.deps.callbackOrigin ?? ctx.deps.baseURL,
    ctx.deps.publicPathPrefix ?? '',
    provider
  );
}

function enabledProvider(
  ctx: AuthAppCtx,
  raw: string
):
  | OauthProviderAdapter
  | { readonly error: string; readonly status: 400 | 404 } {
  if (!isOauthProviderId(raw))
    return { error: 'unsupported_provider', status: 400 };
  return ctx.oauth.get(raw) ?? { error: 'provider_disabled', status: 404 };
}

async function launchIntent(
  c: Context,
  ctx: AuthAppCtx
): Promise<{
  readonly intent: 'sign_in' | 'link';
  readonly linkUserId: string | null;
  readonly pendingLinkId: string | null;
} | null> {
  const ticket = c.req.query('linkTicket') ?? '';
  const pendingToken = c.req.query('pendingLink') ?? '';
  if (ticket.length > 0) {
    const link = await repo(ctx.deps).consumeLinkTicket(ticket);
    if (link === null) return null;
    const { userId, sessionTokenHash: replacedSessionTokenHash } = link;
    return {
      intent: 'link',
      linkUserId: userId,
      pendingLinkId: replacedSessionTokenHash,
    };
  }
  if (pendingToken.length > 0) {
    const pending = await new PendingLinkRepository(
      ctx.deps.getSql(),
      ctx.deps
    ).findByToken(pendingToken);
    return pending === null
      ? null
      : { intent: 'sign_in', linkUserId: null, pendingLinkId: pending.id };
  }
  return { intent: 'sign_in', linkUserId: null, pendingLinkId: null };
}

async function openState(
  ctx: AuthAppCtx,
  args: Parameters<IdpRepository['createOauthState']>[0]
): Promise<Awaited<ReturnType<IdpRepository['createOauthState']>> | null> {
  if (args.linkUserId === null)
    return await repo(ctx.deps).createOauthState(args);
  return await whileHoldingUser(ctx.deps, args.linkUserId, (users) =>
    users.createOauthState(args)
  );
}

function callbackRedirect(
  c: Context,
  callbackUrl: string,
  params: Record<string, string>
): Response {
  const url = new URL(callbackUrl);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  return oauthCallbackResponse(url, c.req.url);
}

export async function handleOauthLaunch(
  c: Context,
  ctx: AuthAppCtx
): Promise<Response> {
  const provider = enabledProvider(ctx, c.req.query('provider') ?? '');
  if ('error' in provider)
    return c.json({ error: provider.error }, provider.status);
  const callbackUrl = c.req.query('callbackUrl') ?? '';
  if (
    callbackUrl.length === 0 ||
    !isTrustedCallbackUrl(callbackUrl, ctx.deps.trustedOrigins)
  ) {
    return c.json({ error: 'invalid_callback_url' }, 400);
  }
  const intent = await launchIntent(c, ctx);
  const opened =
    intent === null
      ? null
      : await openState(ctx, { provider: provider.id, callbackUrl, ...intent });
  if (opened === null) {
    return callbackRedirect(c, callbackUrl, {
      [AUTH_CALLBACK_PARAM.error]: AUTH_ERROR.expired,
    });
  }
  const { state, codeVerifier, nonce } = opened;
  const url = await provider.authorizationUrl({
    redirectUri: redirectUriOf(ctx, provider.id),
    state,
    codeVerifier,
    nonce,
  });
  return c.redirect(url, 302);
}

async function callbackParams(c: Context): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const [key, value] of new URL(c.req.url).searchParams) out[key] = value;
  if (c.req.method === 'POST') {
    const body = await c.req.parseBody().catch(() => ({}));
    for (const [key, value] of Object.entries(body)) {
      if (typeof value === 'string') out[key] = value;
    }
  }
  return out;
}

function providerErrorCode(raw: string): AuthErrorCode {
  return raw === 'access_denied' || raw === 'user_cancelled_authorize'
    ? AUTH_ERROR.cancelled
    : AUTH_ERROR.providerFailed;
}

export function outcomeParams(
  outcome: LinkOutcome
): Record<string, string> | null {
  if (outcome.kind === 'error') {
    return { [AUTH_CALLBACK_PARAM.error]: outcome.error };
  }
  if (outcome.kind === 'link_required') {
    return {
      [AUTH_CALLBACK_PARAM.linkRequired]: outcome.token,
      [AUTH_CALLBACK_PARAM.linkProviders]: outcome.providers.join(','),
      [AUTH_CALLBACK_PARAM.linkEmail]: outcome.email,
      [AUTH_CALLBACK_PARAM.linkProvider]: outcome.provider,
    };
  }
  return null;
}

async function resolveIdentity(args: {
  readonly ctx: AuthAppCtx;
  readonly provider: OauthProviderAdapter;
  readonly oauthState: OauthStateRow;
  readonly callback: ProviderCallback;
}): Promise<LinkOutcome> {
  const { ctx, provider, oauthState } = args;
  let identity: Awaited<ReturnType<OauthProviderAdapter['exchange']>>;
  try {
    identity = await provider.exchange({
      redirectUri: redirectUriOf(ctx, provider.id),
      callback: args.callback,
      codeVerifier: oauthState.code_verifier,
      nonce: oauthState.nonce,
    });
  } catch {
    return { kind: 'error', error: AUTH_ERROR.providerFailed };
  }
  return await ctx.deps.getSql().transaction(async (tx) => {
    const linker = new IdentityLinker(tx, ctx.deps);
    if (oauthState.intent === 'link' && oauthState.link_user_id !== null) {
      return await linker.link(oauthState.link_user_id, identity);
    }
    return await linker.signIn(identity, oauthState.pending_link_id);
  });
}

function isFormPostCallbackRepeat(
  c: Context,
  provider: OauthProviderAdapter,
  params: Record<string, string>
): boolean {
  return (
    provider.callbackMethod === 'POST' &&
    c.req.method === 'POST' &&
    (params['code'] ?? '').length > 0 &&
    (params['error'] ?? '').length === 0
  );
}

export async function handleOauthCallback(
  c: Context,
  ctx: AuthAppCtx
): Promise<Response> {
  const provider = enabledProvider(ctx, c.req.param('provider') ?? '');
  if ('error' in provider)
    return c.json({ error: provider.error }, provider.status);
  const params = await callbackParams(c);
  const state = params['state'] ?? '';
  const oauthState = await repo(ctx.deps).findOauthStateByState(state);
  if (oauthState === null || oauthState.provider !== provider.id) {
    return c.json({ error: 'invalid_state' }, 400);
  }
  if (oauthState.user_id !== null) {
    return isFormPostCallbackRepeat(c, provider, params)
      ? await resumeExchange(c, ctx, oauthState)
      : c.json({ error: 'invalid_state' }, 400);
  }
  return await settleCallback({
    c,
    ctx,
    provider,
    oauthState,
    state,
    params,
  });
}

async function settleCallback(args: {
  readonly c: Context;
  readonly ctx: AuthAppCtx;
  readonly provider: OauthProviderAdapter;
  readonly oauthState: OauthStateRow;
  readonly state: string;
  readonly params: Record<string, string>;
}): Promise<Response> {
  const { c, ctx, provider, oauthState, state, params } = args;
  const r = repo(ctx.deps);
  const code = params['code'] ?? '';
  const providerError = params['error'] ?? '';
  if (providerError.length > 0 || code.length === 0) {
    return await rejectCallback(
      c,
      r,
      oauthState,
      providerErrorCode(providerError)
    );
  }
  if (!(await r.claimOauthState(oauthState.id))) {
    return isFormPostCallbackRepeat(c, provider, params)
      ? await resumeOrReject(c, ctx, provider.id, state)
      : c.json({ error: 'invalid_state' }, 400);
  }
  const outcome = await resolveIdentity({
    ctx,
    provider,
    oauthState,
    callback: { code, user: params['user'] ?? null },
  });
  return await finishCallback(c, ctx, oauthState, outcome);
}

async function rejectCallback(
  c: Context,
  r: IdpRepository,
  oauthState: OauthStateRow,
  error: AuthErrorCode
): Promise<Response> {
  await r.deleteOauthState(oauthState.id);
  return callbackRedirect(c, oauthState.callback_url, {
    [AUTH_CALLBACK_PARAM.error]: error,
  });
}

async function answerWithCode(
  c: Context,
  ctx: AuthAppCtx,
  oauthState: OauthStateRow,
  userId: string
): Promise<Response> {
  const exchangeCode = await whileHoldingUser(ctx.deps, userId, (users) =>
    users.attachExchangeCode({ stateId: oauthState.id, userId })
  );
  if (exchangeCode === null) {
    return await rejectCallback(
      c,
      repo(ctx.deps),
      oauthState,
      AUTH_ERROR.expired
    );
  }
  return callbackRedirect(c, oauthState.callback_url, {
    [AUTH_CALLBACK_PARAM.code]: exchangeCode,
  });
}

async function finishCallback(
  c: Context,
  ctx: AuthAppCtx,
  oauthState: OauthStateRow,
  outcome: LinkOutcome
): Promise<Response> {
  const failure = outcomeParams(outcome);
  if (failure !== null || outcome.kind !== 'signed_in') {
    await repo(ctx.deps).deleteOauthState(oauthState.id);
    return callbackRedirect(c, oauthState.callback_url, failure ?? {});
  }
  return await answerWithCode(c, ctx, oauthState, outcome.userId);
}

async function resumeExchange(
  c: Context,
  ctx: AuthAppCtx,
  oauthState: OauthStateRow
): Promise<Response> {
  const userId = oauthState.user_id;
  if (userId === null) return c.json({ error: 'invalid_state' }, 400);
  return await answerWithCode(c, ctx, oauthState, userId);
}

async function resumeOrReject(
  c: Context,
  ctx: AuthAppCtx,
  providerId: string,
  state: string
): Promise<Response> {
  const again = await repo(ctx.deps).findOauthStateByState(state);
  if (again === null || again.provider !== providerId) {
    return c.json({ error: 'invalid_state' }, 400);
  }
  return await resumeExchange(c, ctx, again);
}
