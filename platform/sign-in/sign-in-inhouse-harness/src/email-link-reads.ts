import type { EmailLinkMail } from '@pkgs/auth-inhouse-server-ts/email-link-delivery';
import type { SignInMethodId } from '@pkgs/auth-root-shared-ts/sign-in-method';
import { isOauthProviderId } from '@pkgs/auth-root-shared-ts/sign-in-method';

import sql from '@pkgs/sql-root-shared-ts/sql';

import { mailboxAddress } from './email-link-model';
import type { AuthSurface } from './types';
import { requireActor } from './types';

export function emailLinksMailed(s: AuthSurface): readonly EmailLinkMail[] {
  return s.store.inbox.all();
}

export function latestEmailLink(
  s: AuthSurface,
  email: string
): EmailLinkMail | null {
  return s.store.inbox.latest(email);
}

export async function emailAccount(
  s: AuthSurface,
  email: string
): Promise<string | null> {
  const address = mailboxAddress(email);
  if (address === null) return null;
  const rows = await s.store.sql.query(sql<{ user_id: string }>`
    SELECT user_id FROM idp_accounts
    WHERE provider = ${'email'} AND provider_user_id = ${address}
    LIMIT 1
  `);
  return rows[0]?.user_id ?? null;
}

function providerIdsOf(body: object): string[] {
  if (!('providers' in body) || !Array.isArray(body.providers)) return [];
  return body.providers.filter((id): id is string => typeof id === 'string');
}

function providersBodyOf(body: unknown): {
  readonly providerIds: string[];
  readonly emailLinks: boolean;
} {
  if (typeof body !== 'object' || body === null) {
    return { providerIds: [], emailLinks: false };
  }
  return {
    providerIds: providerIdsOf(body),
    emailLinks: 'emailLinks' in body && body.emailLinks === true,
  };
}

export async function signInMethodsOffered(
  s: AuthSurface
): Promise<SignInMethodId[]> {
  const res = await s.store.fetch('/auth/providers');
  const body: unknown = await res.json();
  const { providerIds, emailLinks } = providersBodyOf(body);
  return [
    ...providerIds.filter(isOauthProviderId),
    ...(emailLinks ? (['email'] as const) : []),
  ];
}

export function signInMethodsOfferedTo(
  s: AuthSurface,
  clientId: string
): readonly SignInMethodId[] | null {
  return requireActor(s.clients, clientId).offered;
}
