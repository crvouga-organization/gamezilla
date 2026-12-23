import { serviceSyncActor } from '@product/auth-shared/auth-context';
import { MultiplayerGameRepository } from '@product/game-matchmaking-shared/game-repository';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import { isDoAuthoritativeTurnGame } from '@product/game-matchmaking-shared/match-intent';
import {
  matchRoomGame,
  matchRoomTopic,
} from '@product/game-matchmaking-shared/match-room';
import { settleMatchedGame } from '@product/game-matchmaking-shared/match-stand-in';
import { multiplayerDeadlineMs } from '@product/game-matchmaking-shared/multiplayer-clock';
import { scheduleEarlyLook } from '@product/game-matchmaking-shared/multiplayer-deadline';
import { multiplayerPeople } from '@product/game-matchmaking-shared/multiplayer-roster';
import { synchronizeLockedLiveMatch } from '@product/game-matchmaking-shared/synchronize-live-match-mutation';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import { ROOM_SERVICE_IDENTITY } from '@platform/room-shared/service-identity';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';

type Projection = {
  stored: MultiplayerGame;
  nowMs: number;
  serverNow?: () => Date;
  createId: () => string;
};

async function projectLiveMatch(
  tx: SqlTx,
  deadline: Projection,
  rules: TurnGames,
  rooms: RoomServicePort | undefined
): Promise<MultiplayerGame> {
  if (rooms === undefined)
    throw new Error('live match projection requires the injected room service');
  const env: MutationEnv = {
    ...serviceSyncActor(ROOM_SERVICE_IDENTITY),
    now: () => new Date(deadline.nowMs),
    serverNow: deadline.serverNow ?? (() => new Date(deadline.nowMs)),
    createId: deadline.createId,
    turnGames: rules,
    rooms,
  };
  return synchronizeLockedLiveMatch(
    new MultiplayerGameRepository(wrapMutationDb(tx, env).tx),
    deadline.stored,
    env,
    { nowMs: env.now().getTime(), requestId: `projection:${deadline.nowMs}` }
  );
}

function playedSoFar(
  tx: SqlTx,
  projection: Projection,
  rules: TurnGames,
  rooms: RoomServicePort | undefined
): MultiplayerGame | Promise<MultiplayerGame> {
  if (
    rooms === undefined ||
    !isDoAuthoritativeTurnGame(projection.stored, rules)
  )
    return projection.stored;
  return projectLiveMatch(tx, projection, rules, rooms);
}

async function roomIsAhead(
  stored: MultiplayerGame,
  rules: TurnGames,
  rooms: RoomServicePort | undefined
): Promise<boolean> {
  if (rooms === undefined || !isDoAuthoritativeTurnGame(stored, rules))
    return false;
  const shown = matchRoomGame(await rooms.read(matchRoomTopic(stored.id)));
  return shown?.id === stored.id && shown.revision > stored.revision;
}

async function mayBeOver(
  found: MultiplayerGame,
  nowMs: number,
  rules: TurnGames,
  rooms: RoomServicePort | undefined
): Promise<boolean> {
  if (rules.simulation(rules.forPosition(found.fen).id) !== undefined)
    return true;
  const due = multiplayerDeadlineMs(found);
  return due !== null && (due <= nowMs || roomIsAhead(found, rules, rooms));
}

function deadlinePublish(
  createId: () => string,
  serverNow: (() => Date) | undefined
) {
  return serverNow === undefined ? { createId } : { createId, serverNow };
}

export async function settleDueGame(
  tx: SqlTx,
  deadline: {
    gameId: string;
    nowMs: number;
    serverNow?: () => Date;
    createId: () => string;
  },
  rules: TurnGames,
  rooms?: RoomServicePort
): Promise<readonly string[]> {
  const { gameId, nowMs, serverNow, createId } = deadline;
  const repository = new MultiplayerGameRepository(tx);
  const found = await repository.byId(gameId);
  if (found === null || found.outcome !== 'ongoing') return [];
  if (!(await mayBeOver(found, nowMs, rules, rooms))) {
    await scheduleEarlyLook(tx, found, nowMs);
    return [];
  }
  const stored = await repository.owned(gameId, found.white_id, nowMs);
  if (stored.outcome !== 'ongoing') return [];
  const publish = deadlinePublish(createId, serverNow);
  if (rules.simulation(rules.forPosition(stored.fen).id) !== undefined) {
    await projectLiveMatch(tx, { stored, nowMs, ...publish }, rules, rooms);
    return multiplayerPeople(stored);
  }
  const projection = { stored, nowMs, ...publish };
  const current = await playedSoFar(tx, projection, rules, rooms);
  const settled = await settleMatchedGame(current, {
    tx,
    nowMs,
    createId,
    rules,
  });
  if (settled !== current)
    await repository.save(current, settled, nowMs, { server: true, publish });
  return settled === stored ? [] : multiplayerPeople(stored);
}
