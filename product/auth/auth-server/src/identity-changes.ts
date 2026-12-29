import type { RaisedNumbers } from '@platform/sync-engine-server/numbered-transaction';
import {
  changesToOwners,
  type TopicChanges,
} from '@platform/sync-engine-shared/owner-changes';
import type { IdentityPushRowsReader } from './identity-push-rows';

export const IDENTITY_CHANGED_TABLES: readonly string[] = [
  'auth_account_devices',
  'auth_devices',
  'auth_external_accounts',
  'auth_users',
  'profile_deletion_receipts',
];

export type IdentityChange = {
  readonly userIds: readonly string[];
  readonly tables: readonly string[];
  readonly numbers: RaisedNumbers;
  readonly readRows?: IdentityPushRowsReader | undefined;
};

export function identityChanges(userIds: readonly string[]): TopicChanges {
  return changesToOwners(userIds, IDENTITY_CHANGED_TABLES);
}
