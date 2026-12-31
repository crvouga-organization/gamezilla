import { defineOutboxConsumer } from '@platform/outbox-shared/define-consumer';
import type { OutboxPrepareCtx } from '@platform/outbox-shared/types';
import { roomsWithKept } from '@platform/room-server/kept-rooms';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import {
  KEPT_SESSIONS_AT_ONCE,
  keepFinishedSessions,
  sessionsWorthKeeping,
} from '@product/game-session-app-module-shared/finished-sessions';
import {
  type GameSessions,
  GameSessionsAttr,
  gameSessionSeatedPeople,
} from '@product/game-session-shared/game-session-state';
import { spaceRoomTopic } from '@product/spaces-shared/space-room-topic';
import { spaceRoomMembershipChanged } from '@product/spaces-shared/space-withdrawal';

async function lastSessions(
  rooms: RoomServicePort,
  { objectStore }: OutboxPrepareCtx,
  spaceId: string
): Promise<GameSessions> {
  const topic = spaceRoomTopic(spaceId);
  const live = GameSessionsAttr.from(await rooms.read(topic));
  if (sessionsWorthKeeping(live).length > 0) return live;
  return GameSessionsAttr.from(
    await roomsWithKept(rooms, objectStore).read(topic)
  );
}

export function keepFinishedSessionsConsumer(
  loadRules: () => Promise<TurnGames>,
  rooms: RoomServicePort
) {
  return defineOutboxConsumer({
    id: 'game-session.keep-finished-sessions',
    on: spaceRoomMembershipChanged,
    prepare: async (ctx, { change, spaceId }) => {
      if (change !== 'stopped' && change !== 'ended') return null;
      const games = await lastSessions(rooms, ctx, spaceId);
      return sessionsWorthKeeping(games).length === 0
        ? null
        : { games, turnGames: await loadRules() };
    },
    async handler({ tx, clock }, { spaceId }, last) {
      if (last === null) return;
      const { games, turnGames } = last;
      const env = { turnGames, now: () => new Date(clock.now()) };
      const finished = sessionsWorthKeeping(games);
      const batches = Math.ceil(finished.length / KEPT_SESSIONS_AT_ONCE);
      for (let batch = 0; batch < batches; batch += 1)
        await keepFinishedSessions({ tx, env }, spaceId, games);
      const people = finished.flatMap(gameSessionSeatedPeople);
      return { notifyUserIds: [...new Set(people)] };
    },
  });
}
