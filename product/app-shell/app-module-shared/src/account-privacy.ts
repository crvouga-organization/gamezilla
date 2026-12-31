import {
  createMessageNamespace,
  isPlainRecord,
} from '@platform/message-shared/message';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import type {
  MutationAuthorize,
  MutationCtx,
} from '@platform/sync-engine-shared/mutations-types';

export type AccountWithdrawal = { readonly accountId: string };
export const accountWithdrawalChanged = createMessageNamespace(
  'account',
  'privacy'
)(
  'withdrawal-changed',
  (value): value is AccountWithdrawal =>
    isPlainRecord(value) && typeof value['accountId'] === 'string'
);

export type AccountPrivacyContribution = {
  readonly name: string;
  readonly snapshot: (
    ctx: MutationCtx,
    rooms: RoomServicePort
  ) => Promise<unknown>;
  readonly withdraw: (ctx: MutationCtx) => Promise<void>;
  readonly erase: (ctx: MutationCtx, rooms: RoomServicePort) => Promise<void>;
  readonly tables: readonly string[];
  readonly withdrawalStatus:
    | 'immediate'
    | ((ctx: MutationCtx) => Promise<'pending' | 'complete'>);
};

export type AccountPrivacyGuard = (
  contributions: readonly AccountPrivacyContribution[]
) => MutationAuthorize;
