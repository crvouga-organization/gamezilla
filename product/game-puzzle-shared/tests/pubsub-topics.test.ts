import { expect, test } from 'bun:test';
import {
  puzzleContentTopic,
  puzzlePlatformContentTopic,
} from '@product/game-puzzle-shared/content-topic-map';
import { puzzleCatalogueTopic } from '@product/game-puzzle-shared/puzzle-catalogue';
import { GAME_PUZZLE_SERVER } from '@product/game-puzzle-shared/puzzle-sub-server';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';

test('every device is granted the puzzle catalogue topic its queries subscribe to', async () => {
  const topics = await GAME_PUZZLE_SERVER.pubsubTopics?.({
    actorId: 'anyone',
    deviceId: 'anyone',
    accountId: null,
    db: SqlClientImplEmulatesSqlite.open(),
    nowMs: 0,
  });
  expect(topics).toEqual([
    puzzleCatalogueTopic(),
    puzzleContentTopic,
    puzzlePlatformContentTopic,
  ]);
  expect(topics).toEqual([
    'system:chess_puzzles',
    'system:game-puzzle-content',
    'system:game-puzzle-platform-content',
  ]);
});
