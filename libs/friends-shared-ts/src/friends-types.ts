import type { UserWritten } from '@libs/moderation-shared-ts/user-written';

export type FriendshipStatus =
  | 'none'
  | 'friends'
  | 'pending_outgoing'
  | 'pending_incoming'
  | 'blocked_by_me'
  | 'blocked_by_them';

export type FriendProfile = {
  readonly userId: string;
  readonly username: UserWritten<'username'>;
  readonly avatarConfig: string | null;
};

export type FriendRequestStatus =
  | 'pending'
  | 'accepted'
  | 'declined'
  | 'cancelled';

export type FriendRequest = {
  readonly id: string;
  readonly fromUserId: string;
  readonly toUserId: string;
  readonly status: FriendRequestStatus;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly respondedAt: string | null;
};

export type Friend = FriendProfile & {
  readonly friendsSince: string;
};
