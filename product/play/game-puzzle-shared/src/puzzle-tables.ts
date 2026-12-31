import { defineTable } from '@platform/db-schema-shared/define-table';
import { GAME_PLATFORM_NAMESPACE } from '@product/game-matchmaking-shared/durable-names';
import { CONTENT_TABLES } from './content-tables';

const puzzleFeedTable = defineTable({
  domain: GAME_PLATFORM_NAMESPACE,
  name: 'chess_puzzles',
  columns: {
    fen: 'text',
    moves: 'text',
    rating: 'integer',
    rating_deviation: 'integer',
    popularity: 'integer',
    nb_plays: 'integer',
    themes: 'json',
    game_url: 'text',
    opening_tags: 'json',
    position_key: 'text',
  },
  indexes: [['popularity', 'nb_plays']],
  uniqueIndexes: ['position_key'],
  retiredColumns: [
    { name: 'sync_pool', type: 'boolean', note: 'not needed anymore' },
  ],
});

const puzzleFeedProfilesTable = defineTable({
  domain: GAME_PLATFORM_NAMESPACE,
  name: 'chess_puzzle_profiles',
  columns: {
    owner_id: 'text',
    rating: 'integer',
    rating_deviation: 'integer',
    volatility_micros: 'integer',
    last_interaction_at: 'timestamp',
  },
  partialIndexes: [
    { columns: ['rating', 'owner_id'], whereNull: ['deleted_at'] },
  ],
});

export const puzzleFeedRatingEventsTable = defineTable({
  domain: GAME_PLATFORM_NAMESPACE,
  name: 'chess_puzzle_rating_events',
  columns: {
    owner_id: 'text',
    puzzle_id: 'text',
    puzzle_rating: 'integer',
    outcome: 'text',
    score_permille: 'integer',
    rating_before: 'integer',
    rating_after: 'integer',
    rating_deviation_before: 'integer',
    rating_deviation_after: 'integer',
    volatility_micros_after: 'integer',
    at: 'timestamp',
  },
  indexes: [['owner_id', 'outcome', 'at']],
});

const puzzleFeedInteractionsTable = defineTable({
  domain: GAME_PLATFORM_NAMESPACE,
  name: 'chess_puzzle_interactions',
  columns: {
    owner_id: 'text',
    puzzle_id: 'text',
    puzzle_rating: 'integer',
    kind: 'text',
    solve_idx: 'integer',
    uci: 'text',
    correct: 'boolean',
    at: 'timestamp',
    activity_order: { type: 'integer', backfill: { sql: '0' } },
  },
  indexes: [
    ['owner_id', 'activity_order'],
    ['owner_id', 'puzzle_id'],
  ],
  retiredColumns: [
    {
      name: 'rating_before',
      type: 'integer',
      note: 'per-attempt rating lives in chess_puzzle_rating_events',
    },
    {
      name: 'rating_after',
      type: 'integer',
      note: 'per-attempt rating lives in chess_puzzle_rating_events',
    },
  ],
});

const puzzleFeedSettingsTable = defineTable({
  domain: GAME_PLATFORM_NAMESPACE,
  name: 'chess_puzzle_feed_settings',
  columns: {
    owner_id: 'text',
    config: 'text',
  },
});

export const PUZZLE_TABLES = [
  ...CONTENT_TABLES,
  puzzleFeedTable,
  puzzleFeedProfilesTable,
  puzzleFeedSettingsTable,
  puzzleFeedRatingEventsTable,
  puzzleFeedInteractionsTable,
] as const;

export const puzzleStores = {
  ratingEvents: puzzleFeedRatingEventsTable.name,
} as const;
