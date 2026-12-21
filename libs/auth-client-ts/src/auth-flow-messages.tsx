import type { I18n } from '@lingui/core';
import { msg } from '@lingui/core/macro';
import { AuthFlowError } from '@pkgs/auth-root-client-ts/auth-flow-error';
import {
  type EmailLinkRefusal,
  EmailLinkRefusedError,
} from '@pkgs/auth-root-client-ts/email-link-refused-error';
import type { AuthErrorCode } from '@pkgs/auth-root-shared-ts/auth-error-code';
import type { SignInMethodId } from '@pkgs/auth-root-shared-ts/sign-in-method';
import { HttpNetworkError } from '@pkgs/http-client-shared-ts/http-network-error';
import { explained } from '@pkgs/ui-semantic-client-ts/semantic-content';

const MESSAGES = {
  cancelled: msg`Sign-in was cancelled or didn't finish.`,
  provider_failed: msg`The sign-in provider couldn't finish. Try again in a moment.`,
  identity_already_linked: msg`That account already signs in to a different account here. Sign in with it to use that account instead.`,
  provider_already_linked: msg`This account already has a sign-in method from that provider. Remove it first to use a different one.`,
  last_identity: msg`This is your only way to sign in, so it can't be removed.`,
  link_mismatch: msg`That isn't the account the address matched, so nothing was connected.`,
  expired: msg`That took too long. Start again.`,
} as const satisfies Record<AuthErrorCode, unknown>;

const EMAIL_LINK_MESSAGES = {
  invalid_address: msg`Enter a valid email address.`,
  throttled: msg`Too many attempts. Try again later.`,
  unavailable: msg`Signing in by email isn't available.`,
} as const satisfies Record<EmailLinkRefusal, unknown>;

const NEEDS_CONNECTION = msg`This needs a connection. Check yours, or work online if you chose to work offline.`;

const PROVIDER_NAMES = {
  google: msg`Google`,
  apple: msg`Apple`,
  email: msg`Email`,
} as const satisfies Record<SignInMethodId, unknown>;

export function providerName(i18n: I18n, provider: SignInMethodId): string {
  return i18n._(PROVIDER_NAMES[provider]);
}

export function authFlowReason(i18n: I18n, error: unknown): string | null {
  if (error instanceof AuthFlowError) return i18n._(MESSAGES[error.code]);
  if (error instanceof EmailLinkRefusedError) {
    return i18n._(EMAIL_LINK_MESSAGES[error.refusal]);
  }
  if (error instanceof HttpNetworkError) return i18n._(NEEDS_CONNECTION);
  return null;
}

export async function explainingAuthFailure(
  i18n: I18n,
  request: () => Promise<unknown>
): Promise<void> {
  try {
    await request();
  } catch (error) {
    const reason = authFlowReason(i18n, error);
    throw reason === null ? error : explained(reason);
  }
}
