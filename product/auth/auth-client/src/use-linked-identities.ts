import type { SignInMethodId } from '@platform/sign-in-shared/sign-in-method';
import { isSignInMethodId } from '@platform/sign-in-shared/sign-in-method';
import sql from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { type Accessor, createMemo } from 'solid-js';

import { useHasAuthSession } from './access-facts';
import { useMyId } from './use-current-user';

export type LinkedIdentity = {
  readonly provider: SignInMethodId;
  readonly email: string | null;
  readonly emailVerified: boolean;
  readonly isPrivateEmail: boolean;
  readonly emailForwarding: boolean;
};

type Row = {
  readonly provider: string;
  readonly metadata: unknown;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function metadataOf(raw: unknown): Record<string, unknown> {
  if (typeof raw === 'string') {
    try {
      const parsed: unknown = JSON.parse(raw);
      return isRecord(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  return isRecord(raw) ? raw : {};
}

function toIdentity(row: Row): LinkedIdentity | null {
  if (!isSignInMethodId(row.provider)) return null;
  const meta = metadataOf(row.metadata);
  return {
    provider: row.provider,
    email: typeof meta['email'] === 'string' ? meta['email'] : null,
    emailVerified: meta['emailVerified'] === true,
    isPrivateEmail: meta['isPrivateEmail'] === true,
    emailForwarding: meta['emailForwarding'] !== false,
  };
}

function saysHowYouSignIn(row: Row): boolean {
  return (
    isSignInMethodId(row.provider) ||
    typeof metadataOf(row.metadata)['email'] === 'string'
  );
}

export type LinkedIdentities = {
  readonly identities: Accessor<readonly LinkedIdentity[]>;
  readonly isLoading: Accessor<boolean>;
  readonly accountArrived: Accessor<boolean>;
};

export function useLinkedIdentities(): LinkedIdentities {
  const hasSession = useHasAuthSession();
  const userId = useMyId();
  const watchId = createMemo(() =>
    hasSession() && userId().length > 0 ? userId() : ''
  );
  const rows = createQuery(
    () => sql<Row>`
    SELECT provider, metadata
    FROM auth_external_accounts
    WHERE user_id = ${watchId()}
      AND deleted_at IS NULL
    ORDER BY provider
  `
  );
  const identities = createMemo(() =>
    rows
      .rows()
      .map(toIdentity)
      .filter((row): row is LinkedIdentity => row !== null)
  );
  return {
    identities,
    isLoading: rows.isLoading,
    accountArrived: () => rows.rows().some(saysHowYouSignIn),
  };
}
