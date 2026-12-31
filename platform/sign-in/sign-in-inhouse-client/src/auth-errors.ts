import { AuthFlowError } from '@platform/sign-in-client/auth-flow-error';
import { AuthLinkRequiredError } from '@platform/sign-in-client/auth-link-required-error';
import { AUTH_CALLBACK_PARAM } from '@platform/sign-in-inhouse-shared/auth-constants';
import { isAuthErrorCode } from '@platform/sign-in-shared/auth-error-code';
import type { SignInMethodId } from '@platform/sign-in-shared/sign-in-method';
import { isSignInMethodId } from '@platform/sign-in-shared/sign-in-method';

export type CallbackOutcome =
  | { readonly kind: 'code'; readonly code: string }
  | { readonly kind: 'error'; readonly error: AuthFlowError }
  | { readonly kind: 'link_required'; readonly error: AuthLinkRequiredError }
  | { readonly kind: 'none' };

function providers(raw: string | null): SignInMethodId[] {
  return (raw ?? '').split(',').filter(isSignInMethodId);
}

export function readCallbackOutcome(url: string): CallbackOutcome {
  try {
    return readOutcomeParams(new URL(url).searchParams);
  } catch {
    return { kind: 'none' };
  }
}

export function emailLinkTokenIn(url: string): string | null {
  try {
    const token = new URL(url).searchParams.get(AUTH_CALLBACK_PARAM.emailLink);
    return token !== null && token.length > 0 ? token : null;
  } catch {
    return null;
  }
}

export function readOutcomeParams(params: URLSearchParams): CallbackOutcome {
  const code = params.get(AUTH_CALLBACK_PARAM.code) ?? '';
  if (code.length > 0) return { kind: 'code', code };
  const token = params.get(AUTH_CALLBACK_PARAM.linkRequired) ?? '';
  const provider = params.get(AUTH_CALLBACK_PARAM.linkProvider) ?? '';
  if (token.length > 0 && isSignInMethodId(provider)) {
    return {
      kind: 'link_required',
      error: new AuthLinkRequiredError({
        token,
        email: params.get(AUTH_CALLBACK_PARAM.linkEmail) ?? '',
        providers: providers(params.get(AUTH_CALLBACK_PARAM.linkProviders)),
        provider,
      }),
    };
  }
  const raw = params.get(AUTH_CALLBACK_PARAM.error) ?? '';
  if (isAuthErrorCode(raw)) {
    return { kind: 'error', error: new AuthFlowError(raw) };
  }
  return { kind: 'none' };
}
