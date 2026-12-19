import { defineTable } from '@pkgs/db-schema-root-shared-ts/define-table';

export const friendsRequests = defineTable({
  domain: 'friends',
  name: 'friends_requests',
  columns: {
    from_user_id: 'text',
    to_user_id: 'text',
    status: 'text',
    message: 'text',
    responded_at: 'timestamp',
  },
  indexes: [
    ['to_user_id', 'status'],
    ['from_user_id', 'status'],
  ],
});

export const friendsFriendships = defineTable({
  domain: 'friends',
  name: 'friends_friendships',
  columns: {
    user_low: 'text',
    user_high: 'text',
    source_request_id: 'text',
  },
  uniqueIndexes: [['user_low', 'user_high']],
  indexes: [['user_high', 'user_low']],
});

export const friendsBlocks = defineTable({
  domain: 'friends',
  name: 'friends_blocks',
  columns: {
    blocker_id: 'text',
    blocked_id: 'text',
  },
  uniqueIndexes: [['blocker_id', 'blocked_id']],
  indexes: [['blocked_id', 'blocker_id']],
});

export const friendsReports = defineTable({
  domain: 'friends',
  name: 'friends_reports',
  columns: {
    reporter_id: 'text',
    subject_id: 'text',
    reason: 'text',
    target_kind: 'text',
    target_id: 'text',
    evidence: 'text',
    detail: 'text',
    decision: 'text',
    reviewed_at: 'timestamp',
    review_key: 'text',
  },
  uniqueIndexes: [['reporter_id', 'subject_id', 'target_kind', 'target_id']],
  indexes: [
    ['subject_id', 'created_at'],
    ['decision', 'created_at'],
    ['reporter_id', 'created_at'],
  ],
});

export const FRIENDS_TABLES = [
  friendsReports,
  friendsRequests,
  friendsFriendships,
  friendsBlocks,
] as const;
