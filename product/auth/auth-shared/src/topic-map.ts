import { isPlainRecord } from '@platform/message-shared/message';
import type {
  TopicMap,
  TopicMapCtx,
} from '@platform/sync-engine-shared/topic-map';
import type { QueryRow } from '@platform/sync-engine-shared/v2';
import { userTopic } from '@product/app-module-shared/sync';

function personOf(row: QueryRow, ctx: TopicMapCtx): readonly string[] {
  return [`user:${String(row['user_id'] ?? ctx.actorId)}`];
}

export const AUTH_TOPIC_MAP = {
  auth_users: {
    topics(row, ctx) {
      return [`user:${String(row['id'] ?? ctx.actorId)}`];
    },
  },
  auth_devices: { topics: personOf },
  auth_account_devices: { topics: personOf },
  auth_external_accounts: { topics: personOf },
} satisfies TopicMap;

export const AUTH_REVOCATION_EVENT_TYPE = 'auth.revocation' as const;

export type AuthRevocationReason =
  | 'account_withdrawn'
  | 'account_erased'
  | 'session_revoked'
  | 'signed_out'
  | 'identity_unlinked'
  | 'permissions_changed';

export type AuthRevocationEvent = {
  readonly type: typeof AUTH_REVOCATION_EVENT_TYPE;
  readonly accountId: string;
  readonly reason: AuthRevocationReason;
  readonly issuedAtMs: number;
};

const VALID_REASONS = new Set<string>([
  'account_withdrawn',
  'account_erased',
  'session_revoked',
  'signed_out',
  'identity_unlinked',
  'permissions_changed',
]);

export function AUTH_REVOCATION_TOPIC(accountId: string): string {
  return userTopic(accountId);
}

export function isAuthRevocationEvent(
  value: unknown
): value is AuthRevocationEvent {
  if (!isPlainRecord(value)) return false;
  return (
    value['type'] === AUTH_REVOCATION_EVENT_TYPE &&
    typeof value['accountId'] === 'string' &&
    value['accountId'].length > 0 &&
    typeof value['reason'] === 'string' &&
    VALID_REASONS.has(value['reason']) &&
    typeof value['issuedAtMs'] === 'number' &&
    Number.isFinite(value['issuedAtMs'])
  );
}
