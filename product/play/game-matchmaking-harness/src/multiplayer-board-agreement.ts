import sql from '@platform/sql-shared/sql';
import { MultiplayerGameRepository } from '@product/game-matchmaking-shared/game-repository';
import {
  MULTIPLAYER_GAME_COLUMNS,
  type MultiplayerGame,
} from '@product/game-matchmaking-shared/game-state';
import {
  matchRoomGame,
  matchRoomTopic,
} from '@product/game-matchmaking-shared/match-room';
import type { ProductHarness } from '@product/test-world-harness/harness';
import {
  actorLocalSql,
  playerIdOf,
} from '@product/test-world-harness/identity';
import { multiplayerBoardShown } from './multiplayer-board';
import { multiplayerSpaceId } from './multiplayer-spaces';

export type BoardPair = readonly [
  MultiplayerGame | null,
  MultiplayerGame | null,
];

type Result = Pick<
  MultiplayerGame,
  'id' | 'revision' | 'outcome' | 'reason'
> & { readonly rematch_offer_by?: string | null | undefined };

function result(game: Result | null) {
  if (game === null) return 'missing';
  const offer = game.rematch_offer_by;
  const rematch = offer ? 'offered' : offer === '' ? 'cleared' : 'none';
  return `${game.id}@${game.revision}:${game.outcome}${game.reason ? `/${game.reason}` : ''}/${rematch}`;
}

async function probe(read: () => Promise<string>) {
  try {
    return await read();
  } catch (error) {
    return `unavailable (${String(error).slice(0, 160)})`;
  }
}

async function topicSequences(s: ProductHarness, actor: string) {
  const db = actorLocalSql(s, actor);
  if (db === null) return 'no local database';
  const owner = await playerIdOf(s, actor);
  const space = await multiplayerSpaceId(s, actor);
  const topics = [`user:${owner}`, `room:${space}`];
  const local = await db.query(sql<{ topic: string; last_push_seq: string }>`
    SELECT topic, last_push_seq FROM sync_engine_push_applied WHERE topic IN (${topics[0]}, ${topics[1]})`);
  const allocated = await s.harness.serverSql.sqlClient.query(sql<{
    topic: string;
    n: number;
  }>`
    SELECT topic, n FROM sync_engine_topic_seq WHERE topic IN (${topics[0]}, ${topics[1]})`);
  return topics
    .map((topic) => {
      const received = local.find((row) => row.topic === topic)?.last_push_seq;
      const sent = allocated.find((row) => row.topic === topic)?.n;
      return `${topic.split(':')[0]}=${received ?? 'none'}/${sent ?? 'none'}`;
    })
    .join(',');
}

export async function describeBoardAgreement(
  s: ProductHarness,
  actors: readonly [string, string],
  boards: BoardPair,
  gameId: string | undefined
) {
  const [a, b] = boards;
  const fields = MULTIPLAYER_GAME_COLUMNS.filter(
    (key) => a?.[key] !== b?.[key]
  );
  const details = [
    `${actors[0]}.local=${result(a)}`,
    `${actors[1]}.local=${result(b)}`,
    `different=${fields.join(',') || 'none'}`,
  ];
  for (const actor of actors) {
    const screen = await probe(async () => {
      const board = await multiplayerBoardShown(s, actor);
      return board.gameId === null
        ? 'missing'
        : `${board.gameId}@${board.revision}:${board.outcome}`;
    });
    details.push(
      `${actor}.screen=${screen}`,
      `${actor}.pushFloor/allocated=${await probe(() => topicSequences(s, actor))}`
    );
  }
  if (gameId !== undefined) {
    const server = await probe(async () =>
      result(
        await new MultiplayerGameRepository(s.harness.serverSql.sqlClient).byId(
          gameId
        )
      )
    );
    const room = await probe(async () =>
      result(
        matchRoomGame(
          await s.harness.roomNode.services.read(matchRoomTopic(gameId))
        )
      )
    );
    details.push(`server=${server}`, `room=${room}`);
  }
  return details.join(' ');
}
