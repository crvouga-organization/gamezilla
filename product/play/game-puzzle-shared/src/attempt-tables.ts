import { defineTable } from '@platform/db-schema-shared/define-table';

const puzzleContentAttempts = defineTable({
  domain: 'puzzle_content',
  name: 'puzzle_content_attempts',
  columns: {
    owner_id: 'text',
    puzzle_id: 'text',
    source_id: 'text',
    game_id: 'text',
    mode: 'text',
    pack_revision_id: 'text',
    current_position_id: 'text',
    activity_order: { type: 'integer', backfill: { sql: '0' } },
    rules_version: { type: 'integer', backfill: { sql: '1' } },
    active_ms: 'integer',
  },
  indexes: [
    ['owner_id', 'pack_revision_id'],
    ['owner_id', 'activity_order'],
    ['owner_id', 'game_id', 'mode', 'pack_revision_id'],
  ],
});

const puzzleContentPositions = defineTable({
  domain: 'puzzle_content',
  name: 'puzzle_content_positions',
  columns: {
    owner_id: 'text',
    attempt_id: 'text',
    parent_id: 'text',
    history: 'text',
    conflicted: 'boolean',
  },
  indexes: ['attempt_id'],
});

export const puzzleContentCompletions = defineTable({
  domain: 'puzzle_content',
  name: 'puzzle_content_completions',
  columns: {
    owner_id: 'text',
    puzzle_id: 'text',
    puzzle_revision_id: 'text',
    attempt_id: 'text',
    position_id: 'text',
    statistics: 'text',
    best_moves: 'integer',
    best_duration_ms: 'integer',
  },
  indexes: ['puzzle_revision_id'],
  uniqueIndexes: [['owner_id', 'puzzle_revision_id']],
});

const puzzleContentDailyResults = defineTable({
  domain: 'puzzle_content',
  name: 'puzzle_content_daily_results',
  columns: {
    owner_id: 'text',
    game_id: 'text',
    day: 'integer',
    puzzle_id: 'text',
    outcome: 'text',
    moves: 'integer',
    duration_ms: 'integer',
    hints: 'integer',
    stars: 'integer',
    started_at: 'timestamp',
    finished_at: 'timestamp',
    solved_at: 'timestamp',
  },
  uniqueIndexes: [['owner_id', 'day', 'game_id']],
});

export const ATTEMPT_TABLES = [
  puzzleContentAttempts,
  puzzleContentPositions,
  puzzleContentCompletions,
  puzzleContentDailyResults,
] as const;
