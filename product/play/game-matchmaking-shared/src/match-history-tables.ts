import { defineTable } from '@platform/db-schema-shared/define-table';

export const MATCH_HISTORY_DOMAIN = 'match_history';

// Phase 3 note: db-schema currently rejects 'id' in uniqueIndexes
// (parse-schema-literal.ts:149-153). On this plain table, id is already the
// primary key and created_at stores the DO-frozen ended_at timestamp so
// bookmark.ts works unchanged and Phase 3 can add UNIQUE (id, created_at)
// during ATTACH PARTITION after #4453 lands.
export const matchHistory = defineTable({
  domain: MATCH_HISTORY_DOMAIN,
  name: 'match_history',
  columns: {
    white_id: 'text',
    black_id: 'text',
    rematch_of: 'text',
    meta: 'integer',
    ratings: 'integer',
    payload: 'text',
  },
  indexes: [
    ['white_id', 'created_at'],
    ['black_id', 'created_at'],
  ],
});

// Sparse side table: 0 rows and 0 index bytes for 2-player matches.
export const matchHistoryExtraSeats = defineTable({
  domain: MATCH_HISTORY_DOMAIN,
  name: 'match_history_extra_seats',
  columns: {
    match_id: 'text',
    owner_id: 'text',
    seat: 'integer',
    ended_at: 'timestamp',
  },
  uniqueIndexes: [['match_id', 'seat']],
  indexes: [['owner_id', 'ended_at']],
});

// Sparse side table: 0 rows and 0 index bytes for online matches.
export const matchHistorySpaces = defineTable({
  domain: MATCH_HISTORY_DOMAIN,
  name: 'match_history_spaces',
  columns: {
    match_id: 'text',
    space_id: 'text',
    ended_at: 'timestamp',
  },
  uniqueIndexes: ['match_id'],
  indexes: [['space_id', 'ended_at']],
});

export const MATCH_HISTORY_TABLES = [
  matchHistory,
  matchHistoryExtraSeats,
  matchHistorySpaces,
] as const;
