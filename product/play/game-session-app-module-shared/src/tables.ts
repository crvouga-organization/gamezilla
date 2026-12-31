import { defineTable } from '@platform/db-schema-shared/define-table';
import { GAME_PLATFORM_NAMESPACE } from '@product/game-matchmaking-shared/durable-names';

const gameSessionSeats = defineTable({
  domain: GAME_PLATFORM_NAMESPACE,
  name: 'chess_game_session_seats',
  columns: {
    owner_id: 'text',
    space_id: 'text',
    game_session_id: 'text',
    under_way: 'boolean',
  },
  uniqueIndexes: [['owner_id', 'space_id']],
});

export const GAME_SESSION_SEATS_TABLES = [gameSessionSeats] as const;

export const finishedSessions = defineTable({
  domain: 'game',
  name: 'game_finished_sessions',
  columns: {
    space_id: 'text',
    game_id: 'text',
    white_id: 'text',
    black_id: 'text',
    red_id: 'text',
    blue_id: 'text',
    outcome: 'text',
    winners: 'text',
    started_at: 'timestamp',
    ended_at: 'timestamp',
    record: 'text',
  },
  indexes: ['space_id'],
});

export const lessonCompletions = defineTable({
  domain: 'game',
  name: 'game_lesson_completions',
  columns: {
    owner_id: 'text',
    game_id: 'text',
    lesson_id: 'text',
  },
  uniqueIndexes: [['owner_id', 'game_id', 'lesson_id']],
});

export const gameControls = defineTable({
  domain: 'game',
  name: 'game_controls',
  columns: {
    owner_id: 'text',
    control: 'text',
    level: 'integer',
  },
  uniqueIndexes: [['owner_id', 'control']],
});
