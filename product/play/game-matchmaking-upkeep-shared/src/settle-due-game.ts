import type { RoomServicePort } from '@platform/room-shared/room-service';
import { ROOM_SERVICE_IDENTITY } from '@platform/room-shared/service-identity';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import { serviceSyncActor } from '@product/auth-shared/auth-context';
import { MultiplayerGameRepository } from '@product/game-matchmaking-shared/game-repository';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import { runLiveMatchCommand } from '@product/game-matchmaking-shared/live-match-command';
import { isDoAuthoritativeTurnGame } from '@product/game-matchmaking-shared/match-intent';
import {
  matchRoomGame,
  matchRoomTopic,
} from '@product/game-matchmaking-shared/match-room';
import { settleMatchedGame } from '@product/game-matchmaking-shared/match-stand-in';
import { matchTurnLimit } from '@product/game-matchmaking-shared/match-turn-limit';
import { multiplayerDeadlineMs } from '@product/game-matchmaking-shared/multiplayer-clock';
import {
  scheduleEarlyLook,
  scheduleMultiplayerDeadline,
} from '@product/game-matchmaking-shared/multiplayer-deadline';
import { multiplayerPeople } from '@product/game-matchmaking-shared/multiplayer-roster';
import { synchronizeLockedLiveMatch } from '@product/game-matchmaking-shared/synchronize-live-match-mutation';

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
  | { readonly kind: 'reschedule'; readonly game: MultiplayerGame }
  | {
      readonly kind: 'room-synced';
      readonly accepted: MultiplayerGame;
      readonly simulation: boolean;
    }
  | { readonly kind: 'settle' };

type LockedDueGame = {
  readonly stored: MultiplayerGame;
  readonly prepared?: PreparedSettleDueGame | undefined;
};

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

function shouldRescheduleRoomGame(
  args: {
    readonly found: MultiplayerGame;
    readonly accepted: MultiplayerGame;
    readonly nowMs: number;
    readonly simulation: boolean;
  },
  rules: TurnGames
): boolean {
  const { found, accepted, nowMs, simulation } = args;
  if (simulation || !isDoAuthoritativeTurnGame(found, rules)) return false;
  if (accepted.outcome !== 'ongoing') return false;
  const deadline = multiplayerDeadlineMs(accepted);
  if (deadline !== null) return deadline > nowMs;
  return matchTurnLimit(accepted, rules) === null;
}

async function syncDirectDoGame(
  args: {
    readonly repository: MultiplayerGameRepository;
    readonly found: MultiplayerGame;
    readonly nowMs: number;
  },
  rules: TurnGames,
  rooms: RoomServicePort | undefined
): Promise<PreparedSettleDueGame | undefined> {
  const { repository, found, nowMs } = args;
  if (rooms === undefined || !isDoAuthoritativeTurnGame(found, rules))
    return undefined;
  const accepted = await runLiveMatchCommand(
    { rooms, games: repository },
    found,
    { actorId: ROOM_SERVICE_IDENTITY, kind: 'sync' },
    `projection:${nowMs}`
  );
  if (accepted === null) return { kind: 'noop' };
  return shouldRescheduleRoomGame(
    { found, accepted, nowMs, simulation: false },
    rules
  )
    ? { kind: 'reschedule', game: accepted }
    : { kind: 'room-synced', accepted, simulation: false };
}

export async function prepareSettleDueGame(
  db: SqlTx,
  deadline: Pick<DeadlineInput, 'gameId' | 'nowMs'>,
  rules: TurnGames,
  rooms?: RoomServicePort
): Promise<PreparedSettleDueGame> {
  const { gameId, nowMs } = deadline;
  const games = new MultiplayerGameRepository(db);
  const found = await games.byId(gameId);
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
      { rooms, games },
      found,
      { actorId: ROOM_SERVICE_IDENTITY, kind: 'sync' },
      `projection:${nowMs}`
    );
    if (accepted === null) return { kind: 'noop' };
    if (
      shouldRescheduleRoomGame({ found, accepted, nowMs, simulation }, rules)
    ) {
      return { kind: 'reschedule', game: accepted };
    }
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

async function loadPreparedRoomLocked(
  repository: MultiplayerGameRepository,
  deadline: DeadlineInput,
  prepared: Extract<PreparedSettleDueGame, { readonly kind: 'room-synced' }>
): Promise<LockedDueGame | null> {
  const [initial, inserted] = await Promise.all([
    repository.byId(deadline.gameId),
    repository.lockParticipants(
      multiplayerPeople(prepared.accepted),
      deadline.nowMs
    ),
  ]);
  const stored = await reloadAfterLock(repository, initial, inserted);
  return stored === null ? null : { stored, prepared };
}

async function resolveDirectPrepared(
  tx: SqlTx,
  args: {
    readonly repository: MultiplayerGameRepository;
    readonly found: MultiplayerGame;
    readonly nowMs: number;
  },
  rules: TurnGames,
  rooms: RoomServicePort | undefined
): Promise<{ readonly prepared: PreparedSettleDueGame | undefined } | null> {
  const { repository, found, nowMs } = args;
  if (!(await mayBeOver(found, nowMs, rules, rooms))) {
    await scheduleEarlyLook(tx, found, nowMs);
    return null;
  }
  const synced = await syncDirectDoGame(
    { repository, found, nowMs },
    rules,
    rooms
  );
  if (synced === undefined) return { prepared: undefined };
  if (synced.kind === 'noop') return null;
  if (synced.kind === 'reschedule') {
    await scheduleMultiplayerDeadline(tx, synced.game, nowMs);
    return null;
  }
  return { prepared: synced };
}

function lockTargetFor(
  found: MultiplayerGame,
  prepared: PreparedSettleDueGame | undefined
): MultiplayerGame {
  return prepared?.kind === 'room-synced' ? prepared.accepted : found;
}

async function loadLockedDueGame(
  tx: SqlTx,
  deadline: DeadlineInput,
  rules: TurnGames,
  rooms?: RoomServicePort
): Promise<LockedDueGame | null> {
  const { prepared, gameId, nowMs } = deadline;
  const repository = new MultiplayerGameRepository(tx);
  if (prepared?.kind === 'room-synced')
    return loadPreparedRoomLocked(repository, deadline, prepared);
  const found = await repository.byId(gameId);
  if (found === null || found.outcome !== 'ongoing') return null;
  const resolved =
    prepared === undefined
      ? await resolveDirectPrepared(
          tx,
          { repository, found, nowMs },
          rules,
          rooms
        )
      : { prepared };
  if (resolved === null) return null;
  const inserted = await repository.lockParticipants(
    multiplayerPeople(lockTargetFor(found, resolved.prepared)),
    nowMs
  );
  const stored = await reloadAfterLock(repository, found, inserted);
  return stored === null ? null : { stored, prepared: resolved.prepared };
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
  if (prepared?.kind === 'reschedule') {
    await scheduleMultiplayerDeadline(tx, prepared.game, nowMs);
    return [];
  }
  const locked = await loadLockedDueGame(tx, deadline, rules, rooms);
  if (locked === null) return [];
  return settleLockedGame(
    tx,
    {
      stored: locked.stored,
      deadline: { ...deadline, prepared: locked.prepared },
    },
    rules,
    rooms
  );
}
