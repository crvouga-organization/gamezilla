import type { TopicMap } from '@platform/sync-engine-shared/topic-map';
import { CONTENT_TOPIC_MAP } from './content-topic-map';
import { puzzleCatalogueTopic } from './puzzle-catalogue';
import { PUZZLE_RATING_BOOKMARK_OVERLAP_MS } from './rating-events-query';

export const PUZZLE_TOPIC_MAP = {
  ...CONTENT_TOPIC_MAP,
  chess_puzzle_profiles: {
    topics(_row, ctx) {
      return [`user:${ctx.actorId}`];
    },
  },
  chess_puzzle_feed_settings: {
    topics(_row, ctx) {
      return [`user:${ctx.actorId}`];
    },
  },
  chess_puzzle_rating_events: {
    topics(_row, ctx) {
      return [`user:${ctx.actorId}`];
    },
    reachesBehindBookmarks: (row, ctx) => {
      if (row['deleted_at'] != null || row['owner_id'] == null) return true;
      const raw = row['at'];
      const atMs =
        raw instanceof Date ? raw.getTime() : Date.parse(String(raw ?? ''));
      if (Number.isNaN(atMs)) return true;
      return (
        ctx !== undefined &&
        atMs < ctx.nowMs - PUZZLE_RATING_BOOKMARK_OVERLAP_MS
      );
    },
  },
  chess_puzzle_interactions: {
    topics(_row, ctx) {
      return [`user:${ctx.actorId}`];
    },
    reachesBehindBookmarks: (row) =>
      row['deleted_at'] != null || row['owner_id'] == null,
  },
  chess_puzzles: {
    topics() {
      return [puzzleCatalogueTopic()];
    },
    fallbackTopics() {
      return [puzzleCatalogueTopic()];
    },
  },
} satisfies TopicMap;
