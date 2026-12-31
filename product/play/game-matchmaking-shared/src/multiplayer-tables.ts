import { defineTable } from '@platform/db-schema-shared/define-table';
import { GAME_PLATFORM_NAMESPACE } from './durable-names';

export const multiplayerGames = defineTable({
  domain: GAME_PLATFORM_NAMESPACE,
  name: 'chess_multiplayer_games',
  columns: {
    match_id: 'text',
    white_id: 'text',
    black_id: 'text',
    red_id: 'text',
    blue_id: 'text',
    fen: 'text',
    pgn: 'text',
    turn_times: 'text',
    revision: 'integer',
    turn: 'text',
    outcome: 'text',
    winners: 'text',
    reason: 'text',
    time_control: 'text',
    white_ms: 'integer',
    black_ms: 'integer',
    red_ms: 'integer',
    blue_ms: 'integer',
    clock_at_ms: 'integer',
    paused_at_ms: 'integer',
    draw_offer_by: 'text',
    rematch_offer_by: 'text',
    draw_votes: 'text',
    rematch_votes: 'text',
    rematch_of: 'text',
    white_rating: 'text',
    black_rating: 'text',
    red_rating: 'text',
    blue_rating: 'text',
    white_rating_diff: 'integer',
    black_rating_diff: 'integer',
    red_rating_diff: 'integer',
    blue_rating_diff: 'integer',
    setup_ready: 'text',
    turn_due_ms: 'integer',
    turn_due_revision: 'integer',
    stand_ins: 'text',
    seat_changes: 'integer',
    stakes: 'text',
  },
  uniqueIndexes: ['match_id'],
  indexes: [
    ['white_id', 'created_at'],
    ['black_id', 'created_at'],
    ['red_id', 'created_at'],
    ['blue_id', 'created_at'],
  ],
});

export const multiplayerRatings = defineTable({
  domain: GAME_PLATFORM_NAMESPACE,
  name: 'chess_multiplayer_ratings',
  columns: {
    owner_id: 'text',
    speed: 'text',
    rating: 'integer',
    rating_deviation: 'integer',
    volatility_micros: 'integer',
    games: 'integer',
    casual_games: 'integer',
  },
  uniqueIndexes: [['owner_id', 'speed']],
});

const multiplayerPlayers = defineTable({
  domain: GAME_PLATFORM_NAMESPACE,
  name: 'chess_multiplayer_players',
  columns: { owner_id: 'text', game_id: 'text' },
  uniqueIndexes: ['owner_id'],
  indexes: ['game_id'],
});

export const opponentSearches = defineTable({
  domain: GAME_PLATFORM_NAMESPACE,
  name: 'chess_opponent_searches',
  columns: {
    owner_id: 'text',
    search_id: 'text',
    space_id: 'text',
    lease_until_ms: 'integer',
    standing: 'text',
    match_id: 'text',
    joined_at_ms: 'integer',
    observed_at_ms: 'integer',
    formulas: 'json',
    time_control: 'text',
    stakes: 'text',
  },
  uniqueIndexes: ['owner_id'],
  indexes: ['space_id'],
});

const multiplayerCommands = defineTable({
  domain: GAME_PLATFORM_NAMESPACE,
  name: 'chess_multiplayer_commands',
  columns: {
    owner_id: 'text',
    request_id: 'text',
    game_id: 'text',
    kind: 'text',
  },
  uniqueIndexes: [['owner_id', 'request_id']],
});

const multiplayerSetups = defineTable({
  domain: GAME_PLATFORM_NAMESPACE,
  name: 'chess_multiplayer_setups',
  columns: {
    game_id: 'text',
    owner_id: 'text',
    side: 'text',
    setup: 'text',
  },
  uniqueIndexes: [['game_id', 'side']],
  indexes: ['owner_id'],
});

const multiplayerHands = defineTable({
  domain: GAME_PLATFORM_NAMESPACE,
  name: 'chess_multiplayer_hands',
  columns: {
    game_id: 'text',
    owner_id: 'text',
    side: 'text',
    hand: 'text',
  },
  uniqueIndexes: [['game_id', 'side']],
  indexes: ['owner_id'],
});

const multiplayerHidden = defineTable({
  domain: GAME_PLATFORM_NAMESPACE,
  name: 'chess_multiplayer_hidden',
  columns: {
    game_id: 'text',
    hidden: 'text',
  },
  uniqueIndexes: ['game_id'],
});

const multiplayerThinkingTimes = defineTable({
  domain: GAME_PLATFORM_NAMESPACE,
  name: 'chess_multiplayer_thinking_times',
  columns: {
    game_id: 'text',
    owner_id: 'text',
    side: 'text',
    turns: 'integer',
    median_ms: 'integer',
    spread_permille: 'integer',
    quick_permille: 'integer',
  },
  uniqueIndexes: [['game_id', 'side']],
  indexes: ['owner_id'],
});

const multiplayerReports = defineTable({
  domain: GAME_PLATFORM_NAMESPACE,
  name: 'chess_multiplayer_reports',
  columns: {
    game_id: 'text',
    reporter_id: 'text',
    subject_id: 'text',
  },
  uniqueIndexes: [['reporter_id', 'game_id', 'subject_id']],
  indexes: [['reporter_id', 'created_at'], 'subject_id'],
});

export const MULTIPLAYER_TABLES = [
  multiplayerGames,
  multiplayerSetups,
  multiplayerHands,
  multiplayerHidden,
  multiplayerPlayers,
  opponentSearches,
  multiplayerCommands,
  multiplayerRatings,
  multiplayerThinkingTimes,
  multiplayerReports,
] as const;
