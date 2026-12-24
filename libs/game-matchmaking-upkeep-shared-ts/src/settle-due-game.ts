import { serviceSyncActor } from '@libs/auth-shared-ts/auth-context';
import { MultiplayerGameRepository } from '@libs/game-matchmaking-shared-ts/game-repository';
import type { MultiplayerGame } from '@libs/game-matchmaking-shared-ts/game-state';
import { runLiveMatchCommand } from '@libs/game-matchmaking-shared-ts/live-match-command';
import { isDoAuthoritativeTurnGame } from '@libs/game-matchmaking-shared-ts/match-intent';
import {
  matchRoomGame,
  matchRoomTopic,
} from '@libs/game-matchmaking-shared-ts/match-room';
import { settleMatchedGame } from '@libs/game-matchmaking-shared-ts/match-stand-in';
import { multiplayerDeadlineMs } from '@libs/game-matchmaking-shared-ts/multiplayer-clock';
import { scheduleEarlyLook } from '@libs/game-matchmaking-shared-ts/multiplayer-deadline';
import { multiplayerPeople } from '@libs/game-matchmaking-shared-ts/multiplayer-roster';
import { synchronizeLockedLiveMatch } from '@libs/game-matchmaking-shared-ts/synchronize-live-match-mutation';
import type { RoomServicePort } from '@pkgs/room-root-shared-ts/room-service';
import { ROOM_SERVICE_IDENTITY } from '@pkgs/room-root-shared-ts/service-identity';
import type { SqlTx } from '@pkgs/sql-client-root-shared-ts/interface';
import type { MutationEnv } from '@pkgs/sync-engine-shared-ts/mutations-types';
import { wrapMutationDb } from '@pkgs/sync-engine-shared-ts/wrap-mutation-db';
import type { TurnGames } from '@pkgs/turn-game-shared-ts/game-rules';

type DeadlineInput = {
  readonly gameId: string;
  readonly nowMs: number;
  readonly serverNow?: () => Date;
  readonly createId: () => string;
  readonly prepared?: PreparedSettleDueGame | undefined;
};

type Projection = {
  stored: MultiplayerGame;
  nowMs: number;
  serverNow?: () => Date;
  createId: () => string;
};

export type PreparedSettleDueGame =
  | { readonly kind: 'noop' }
  | { readonly kind: 'early-look'; readonly game: MultiplayerGame }
  | {
      readonly kind: 'room-synced';
      readonly accepted: MultiplayerGame;
      readonly simulation: boolean;
    }
  | { readonly kind: 'settle' };

function projectionEnv(
  deadline: Pick<Projection, 'nowMs' | 'serverNow' | 'createId'>,
  rules: TurnGames,
  rooms: RoomServicePort | undefined
): MutationEnv {
  return {
    ...serviceSyncActor(ROOM_SERVICE_IDENTITY),
    now: () => new Date(deadline.nowMs),
    serverNow: deadline.serverNow ?? (() => new Date(deadline.nowMs)),
    createId: deadline.createId,
    turnGames: rules,
    ...(rooms === undefined ? {} : { rooms }),
  };
}

async function projectLiveMatch(
  tx: SqlTx,
  deadline: Projection,
  rules: TurnGames,
  rooms: RoomServicePort | undefined
): Promise<MultiplayerGame> {
  if (rooms === undefined)
    throw new Error('live match projection requires the injected room service');
  const env = projectionEnv(deadline, rules, rooms);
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

function hasForwardRoomProgress(
  stored: MultiplayerGame,
  accepted: MultiplayerGame
): boolean {
  if (accepted.id !== stored.id) return false;
  if (accepted.outcome !== stored.outcome) return true;
  if (accepted.revision > stored.revision) return true;
  if (accepted.revision < stored.revision) return false;
  return accepted.fen !== stored.fen || accepted.pgn !== stored.pgn;
}

async function applyPreparedRoomSync(
  tx: SqlTx,
  args: {
    readonly stored: MultiplayerGame;
    readonly accepted: MultiplayerGame;
    readonly nowMs: number;
    readonly serverNow?: () => Date;
    readonly createId: () => string;
  },
  rules: TurnGames,
  rooms: RoomServicePort | undefined
): Promise<MultiplayerGame> {
  if (!hasForwardRoomProgress(args.stored, args.accepted)) return args.stored;
  const env = projectionEnv(args, rules, rooms);
  return new MultiplayerGameRepository(wrapMutationDb(tx, env).tx).save(
    args.stored,
    args.accepted,
    args.nowMs,
    { server: true, decidedInRoom: true, publish: env }
  );
}

export async function prepareSettleDueGame(
  db: SqlTx,
  deadline: Pick<DeadlineInput, 'gameId' | 'nowMs'>,
  rules: TurnGames,
  rooms?: RoomServicePort
): Promise<PreparedSettleDueGame> {
  const { gameId, nowMs } = deadline;
  const found = await new MultiplayerGameRepository(db).byId(gameId);
  if (found === null || found.outcome !== 'ongoing') return { kind: 'noop' };
  if (!(await mayBeOver(found, nowMs, rules, rooms))) {
    return { kind: 'early-look', game: found };
  }
  const simulation =
    rules.simulation(rules.forPosition(found.fen).id) !== undefined;
  if (simulation || isDoAuthoritativeTurnGame(found, rules)) {
    if (rooms === undefined) {
      if (simulation) {
        throw new Error(
          'live match projection requires the injected room service'
        );
      }
      return { kind: 'settle' };
    }
    const accepted = await runLiveMatchCommand(
      rooms,
      found,
      { actorId: ROOM_SERVICE_IDENTITY, kind: 'sync' },
      `projection:${nowMs}`
    );
    return { kind: 'room-synced', accepted, simulation };
  }
  return { kind: 'settle' };
}

async function settlePreparedRoomSynced(
  tx: SqlTx,
  args: {
    readonly stored: MultiplayerGame;
    readonly accepted: MultiplayerGame;
    readonly simulation: boolean;
    readonly deadline: DeadlineInput;
  },
  rules: TurnGames,
  rooms: RoomServicePort | undefined
): Promise<readonly string[]> {
  const { stored, accepted, simulation, deadline } = args;
  const publish = deadlinePublish(deadline.createId, deadline.serverNow);
  const current = await applyPreparedRoomSync(
    tx,
    { stored, accepted, nowMs: deadline.nowMs, ...publish },
    rules,
    rooms
  );
  if (simulation) return multiplayerPeople(stored);
  const settled = await settleMatchedGame(current, {
    tx,
    nowMs: deadline.nowMs,
    createId: deadline.createId,
    rules,
  });
  if (settled !== current) {
    await new MultiplayerGameRepository(tx).save(
      current,
      settled,
      deadline.nowMs,
      { server: true, publish }
    );
  }
  return settled === stored ? [] : multiplayerPeople(stored);
}

async function settleLockedGame(
  tx: SqlTx,
  args: {
    readonly stored: MultiplayerGame;
    readonly deadline: DeadlineInput;
  },
  rules: TurnGames,
  rooms: RoomServicePort | undefined
): Promise<readonly string[]> {
  const { stored, deadline } = args;
  const { prepared, nowMs, createId, serverNow } = deadline;
  if (prepared?.kind === 'room-synced') {
    return settlePreparedRoomSynced(
      tx,
      {
        stored,
        accepted: prepared.accepted,
        simulation: prepared.simulation,
        deadline,
      },
      rules,
      rooms
    );
  }
  const publish = deadlinePublish(createId, serverNow);
  if (rules.simulation(rules.forPosition(stored.fen).id) !== undefined) {
    await projectLiveMatch(tx, { stored, nowMs, ...publish }, rules, rooms);
    return multiplayerPeople(stored);
  }
  const current = await playedSoFar(
    tx,
    { stored, nowMs, ...publish },
    rules,
    rooms
  );
  const settled = await settleMatchedGame(current, {
    tx,
    nowMs,
    createId,
    rules,
  });
  if (settled !== current) {
    await new MultiplayerGameRepository(tx).save(current, settled, nowMs, {
      server: true,
      publish,
    });
  }
  return settled === stored ? [] : multiplayerPeople(stored);
}

async function reloadAfterLock(
  repository: MultiplayerGameRepository,
  game: MultiplayerGame | null,
  inserted: boolean
): Promise<MultiplayerGame | null> {
  if (game === null || game.outcome !== 'ongoing') return null;
  const current = inserted ? await repository.byId(game.id) : game;
  return current !== null && current.outcome === 'ongoing' ? current : null;
}

async function loadLockedDueGame(
  tx: SqlTx,
  deadline: DeadlineInput,
  rules: TurnGames,
  rooms?: RoomServicePort
): Promise<MultiplayerGame | null> {
  const { prepared, gameId, nowMs } = deadline;
  const repository = new MultiplayerGameRepository(tx);
  if (prepared?.kind === 'room-synced') {
    const [initial, inserted] = await Promise.all([
      repository.byId(gameId),
      repository.lockParticipants(multiplayerPeople(prepared.accepted), nowMs),
    ]);
    return reloadAfterLock(repository, initial, inserted);
  }
  const found = await repository.byId(gameId);
  if (found === null || found.outcome !== 'ongoing') return null;
  if (
    prepared === undefined &&
    !(await mayBeOver(found, nowMs, rules, rooms))
  ) {
    await scheduleEarlyLook(tx, found, nowMs);
    return null;
  }
  const inserted = await repository.lockParticipants(
    multiplayerPeople(found),
    nowMs
  );
  return reloadAfterLock(repository, found, inserted);
}

export async function settleDueGame(
  tx: SqlTx,
  deadline: DeadlineInput,
  rules: TurnGames,
  rooms?: RoomServicePort
): Promise<readonly string[]> {
  const { prepared, nowMs } = deadline;
  if (prepared?.kind === 'noop') return [];
  if (prepared?.kind === 'early-look') {
    await scheduleEarlyLook(tx, prepared.game, nowMs);
    return [];
  }
  const stored = await loadLockedDueGame(tx, deadline, rules, rooms);
  if (stored === null) return [];
  return settleLockedGame(tx, { stored, deadline }, rules, rooms);
}
