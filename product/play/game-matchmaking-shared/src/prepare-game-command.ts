import type { SqlTx } from '@platform/sql-client-shared/interface';
import type { MutationCtx } from '@platform/sync-engine-shared/mutations-types';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import {
  requireTurnGames,
  type TurnGames,
} from '@platform/turn-game-shared/game-rules';
import { hydrateSettledGamePgn } from '@product/match-history-shared/match-history-archive';
import { requireInMutationSnapshot } from '@product/permissions-shared/mutation-permission-snapshot';
import type { AppGrantKey } from '@product/permissions-shared/permission-catalog';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import type { GameCommandInput } from './game-command-input';
import { MultiplayerGameRepository } from './game-repository';
import type { MultiplayerGame } from './game-state';
import {
  type MatchRooms,
  pgnExtends,
  replayEndedLiveMatchCommand,
  runLiveMatchCommand,
} from './live-match-command';
import {
  isDoAuthoritativeTurnGame,
  isMatchIntentKind,
  type MatchDecision,
  multiplayerGameFromRoom,
} from './match-intent';
import { matchRoomGame, matchRoomTopic } from './match-room';
import { computerPlays } from './match-turn-limit';
import { settleMultiplayerClock } from './multiplayer-clock';
import { requireMultiplayerDeviceControl } from './multiplayer-device-control';
import { multiplayerPeople } from './multiplayer-roster';
import { readMultiplayerSetups } from './multiplayer-setup';
import { requireMultiplayerParticipantGame } from './multiplayer-space-access';
import { readStandaloneSeatControls } from './standalone-seat-controls';

export type { GameCommandInput } from './game-command-input';

export type GameDecision = (
  game: MultiplayerGame,
  actorId: string,
  nowMs: number,
  tx: SqlTx
) => MultiplayerGame | Promise<MultiplayerGame>;

export type CommandDecision = {
  readonly game: MultiplayerGame;
  readonly decidedInRoom: boolean;
  readonly recorded?: MultiplayerGame;
};

type DeviceControlResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly error: unknown };

export type DeviceControlCheck = Promise<DeviceControlResult>;

type PreparedRoomDecision =
  | { readonly kind: 'decided'; readonly decision: CommandDecision }
  | { readonly kind: 'error'; readonly error: MutationError }
  | { readonly kind: 'authoritative'; readonly game: MultiplayerGame };

export type PreparedGameCommand = {
  readonly deviceControl: DeviceControlResult | undefined;
  readonly roomDecision?: PreparedRoomDecision;
  readonly retryOwners?: readonly string[];
};

const SEATED_COMMANDS: ReadonlySet<GameCommandInput['kind']> = new Set<
  GameCommandInput['kind']
>(['abort', 'resign', 'offer-draw', 'accept-draw', 'decline-draw']);

const PREPARED_COMMANDS = new WeakMap<object, PreparedGameCommand>();

function commandKind(args: GameCommandInput): string {
  return args.kind === 'settle' ? 'sync' : args.kind;
}

function isSimulationCommand(
  stored: MultiplayerGame,
  rules: TurnGames,
  kind: string
): boolean {
  return (
    isMatchIntentKind(kind) &&
    rules.simulation(rules.forPosition(stored.fen).id) !== undefined
  );
}

function isDoTurnCommand(
  stored: MultiplayerGame,
  rules: TurnGames,
  kind: string
): boolean {
  return isMatchIntentKind(kind) && isDoAuthoritativeTurnGame(stored, rules);
}

function isRoomAuthoritativeGame(
  stored: MultiplayerGame,
  rules: TurnGames
): boolean {
  return (
    rules.simulation(rules.forPosition(stored.fen).id) !== undefined ||
    isDoAuthoritativeTurnGame(stored, rules)
  );
}

async function liveIntent(
  ctx: MutationCtx,
  args: GameCommandInput,
  game: MultiplayerGame
): Promise<MatchDecision & { readonly actorId: string }> {
  const actorId = ctx.env.actorId;
  if (args.kind === 'move')
    return {
      kind: 'move',
      actorId,
      revision: args.revision,
      uci: args.uci,
      setups:
        game.setup_ready === null
          ? null
          : await readMultiplayerSetups(ctx.tx, game.id),
    };
  const kind = args.kind === 'settle' ? 'sync' : args.kind;
  if (!isMatchIntentKind(kind))
    throw new Error('this command has no live decision');
  return { actorId, kind };
}

type SavedGames = MatchRooms['games'];

function gamesInSnapshot(stored: MultiplayerGame): SavedGames {
  return {
    byId: (id) => Promise.resolve(id === stored.id ? stored : null),
  };
}

async function askRoom(
  ctx: MutationCtx,
  args: GameCommandInput,
  stored: MultiplayerGame,
  games: SavedGames
): Promise<CommandDecision | null> {
  const rooms = ctx.env.rooms;
  if (rooms === undefined) return null;
  const isOver = stored.outcome !== 'ongoing';
  const ask = isOver ? replayEndedLiveMatchCommand : runLiveMatchCommand;
  const intent = await liveIntent(ctx, args, stored);
  const retry = readPreparedGameCommand(ctx.prepared)?.retryOwners;
  const decided = await ask(
    {
      rooms,
      games,
      readSeatControls: (ownerIds) =>
        readStandaloneSeatControls(
          ctx.tx,
          ownerIds,
          retry === undefined ? 'fresh' : 'retry'
        ),
    },
    stored,
    intent,
    args.requestId
  );
  if (decided === null) return null;
  return { game: isOver ? stored : decided, decidedInRoom: true };
}

function decideInLiveRoom(
  ctx: MutationCtx,
  args: GameCommandInput,
  stored: MultiplayerGame,
  games: SavedGames
): Promise<CommandDecision | null> {
  if (ctx.env.rooms === undefined)
    throw new Error('live matches require the injected room service');
  return askRoom(ctx, args, stored, games);
}

function currentRoomGame(
  roomGame: MultiplayerGame,
  stored: MultiplayerGame,
  { nowMs, rules }: { readonly nowMs: number; readonly rules: TurnGames }
): MultiplayerGame | null {
  if (roomGame.outcome !== 'ongoing') return roomGame;
  const simulation = rules.simulation(rules.forPosition(roomGame.fen).id);
  if (simulation !== undefined) {
    const decoded = simulation.codec.decode(roomGame.fen);
    const result = decoded == null ? null : simulation.result(decoded);
    return result === null
      ? null
      : { ...roomGame, outcome: result.winner, reason: result.reason };
  }
  if (roomGame.revision <= stored.revision) return null;
  return settleMultiplayerClock(roomGame, nowMs, rules);
}

async function roomAuthoritativeGame(
  ctx: MutationCtx,
  stored: MultiplayerGame,
  deciding: { readonly nowMs: number; readonly rules: TurnGames }
): Promise<MultiplayerGame | null> {
  if (stored.outcome !== 'ongoing' || ctx.env.rooms === undefined) return null;
  const shown = matchRoomGame(
    await ctx.env.rooms.read(matchRoomTopic(stored.id))
  );
  if (shown === null || shown.id !== stored.id) return null;
  return currentRoomGame(multiplayerGameFromRoom(shown), stored, deciding);
}

export function requirePlayableSeat(
  stored: MultiplayerGame,
  kind: GameCommandInput['kind'],
  actorId: string
): void {
  if (stored.outcome === 'ongoing' && stored.paused_at_ms !== null)
    throw new MutationError(
      'CHESS_PLAY_UNAVAILABLE',
      'Multiplayer game is temporarily unavailable.'
    );
  if (SEATED_COMMANDS.has(kind) && computerPlays(stored, actorId))
    throw new MutationError(
      'CHESS_SEAT_LEFT',
      'A computer player is already playing your side.'
    );
}

export function startDeviceControlCheck(
  ctx: MutationCtx,
  args: GameCommandInput,
  receiptP: Promise<unknown>
): DeviceControlCheck | undefined {
  if (args.kind === 'settle') return undefined;
  if (args.spaceId === undefined) {
    const checkP: DeviceControlCheck = requireMultiplayerDeviceControl(
      ctx,
      args
    ).then(
      () => ({ ok: true as const }),
      (error: unknown) => ({ ok: false as const, error })
    );
    return receiptP.then(
      (receipt) => (receipt !== undefined ? { ok: true as const } : checkP),
      () => ({ ok: true as const })
    );
  }
  return receiptP.then(
    (receipt) =>
      receipt !== undefined
        ? { ok: true as const }
        : requireMultiplayerDeviceControl(ctx, args).then(
            () => ({ ok: true as const }),
            (error: unknown) => ({ ok: false as const, error })
          ),
    () => ({ ok: true as const })
  );
}

export function readPreparedGameCommand(
  value: unknown
): PreparedGameCommand | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  return PREPARED_COMMANDS.get(value);
}

function preparedResult(
  deviceControl: DeviceControlResult | undefined,
  roomDecision?: PreparedRoomDecision,
  retryOwners?: readonly string[]
): object {
  const token = {};
  PREPARED_COMMANDS.set(token, {
    deviceControl,
    ...(roomDecision === undefined ? {} : { roomDecision }),
    ...(retryOwners === undefined ? {} : { retryOwners }),
  });
  return token;
}

async function captureRoomDecision(
  run: () => Promise<CommandDecision | null>
): Promise<PreparedRoomDecision | undefined> {
  try {
    const decision = await run();
    return decision === null ? undefined : { kind: 'decided', decision };
  } catch (error) {
    if (error instanceof MutationError) return { kind: 'error', error };
    throw error;
  }
}

async function prepareRoomDecision(
  ctx: MutationCtx,
  args: GameCommandInput,
  stored: MultiplayerGame,
  nowMs: number
): Promise<PreparedRoomDecision | undefined> {
  const rules = requireTurnGames(ctx.env);
  const games = new MultiplayerGameRepository(ctx.tx);
  const kind = commandKind(args);
  if (isSimulationCommand(stored, rules, kind)) {
    return captureRoomDecision(() =>
      decideInLiveRoom(ctx, args, stored, games)
    );
  }
  if (isDoTurnCommand(stored, rules, kind)) {
    return captureRoomDecision(() => askRoom(ctx, args, stored, games));
  }
  if (!isMatchIntentKind(kind) && isRoomAuthoritativeGame(stored, rules)) {
    const current = await roomAuthoritativeGame(ctx, stored, { nowMs, rules });
    if (current !== null) return { kind: 'authoritative', game: current };
  }
  return undefined;
}

async function loadPreparedParticipants(
  ctx: MutationCtx,
  args: GameCommandInput,
  permission: AppGrantKey
) {
  const repository = new MultiplayerGameRepository(ctx.tx);
  const receiptP = repository.readReceipt(ctx.env.actorId, args.requestId);
  const deviceControlP = startDeviceControlCheck(ctx, args, receiptP);
  try {
    const [participant, receipt] = await Promise.all([
      requireMultiplayerParticipantGame(ctx, args),
      receiptP,
    ]);
    requireInMutationSnapshot(participant.permissions, permission);
    return { repository, stored: participant.game, receipt, deviceControlP };
  } catch (error) {
    if (deviceControlP !== undefined) await deviceControlP;
    if (error instanceof MutationError) return null;
    throw error;
  }
}

function isPlayableForPrepare(
  stored: MultiplayerGame,
  args: GameCommandInput,
  actorId: string
): boolean {
  if (args.kind === 'settle' && stored.outcome !== 'ongoing') return false;
  if (stored.outcome === 'ongoing' && stored.paused_at_ms !== null)
    return false;
  return !(SEATED_COMMANDS.has(args.kind) && computerPlays(stored, actorId));
}

function missingRoomOwners(
  stored: MultiplayerGame,
  args: GameCommandInput,
  rules: TurnGames
) {
  return stored.outcome === 'ongoing' &&
    isDoTurnCommand(stored, rules, commandKind(args))
    ? multiplayerPeople(stored)
    : undefined;
}

export async function prepareGameCommand(
  ctx: MutationCtx,
  args: GameCommandInput,
  permission: AppGrantKey = PERMISSION.gameMultiplayerPlay
): Promise<object | undefined> {
  const serverNow = ctx.env.serverNow;
  if (serverNow === undefined || ctx.env.rooms === undefined) return undefined;
  const loaded = await loadPreparedParticipants(ctx, args, permission);
  if (loaded === null) return undefined;
  const { repository, receipt, deviceControlP } = loaded;
  const deviceControl =
    deviceControlP === undefined ? undefined : await deviceControlP;
  if (repository.checkReceipt(receipt, args.gameId, args.kind)) {
    return preparedResult({ ok: true });
  }
  if (deviceControl !== undefined && !deviceControl.ok) {
    return preparedResult(deviceControl);
  }
  if (!isPlayableForPrepare(loaded.stored, args, ctx.env.actorId)) {
    return preparedResult(deviceControl);
  }
  // A settled row leaves its position to the archive, and the rules need one.
  const stored = await hydrateSettledGamePgn(ctx.tx, loaded.stored);
  const roomDecision = await prepareRoomDecision(
    ctx,
    args,
    stored,
    serverNow().getTime()
  );
  const retryOwners =
    roomDecision === undefined
      ? missingRoomOwners(stored, args, requireTurnGames(ctx.env))
      : undefined;
  return preparedResult(deviceControl, roomDecision, retryOwners);
}

export async function decideLiveRoomCommand(
  ctx: MutationCtx,
  args: GameCommandInput,
  stored: MultiplayerGame,
  deciding: {
    readonly nowMs: number;
    readonly rules: TurnGames;
    readonly decide: GameDecision;
  }
): Promise<CommandDecision | null> {
  const { rules } = deciding;
  const games = gamesInSnapshot(stored);
  const kind = commandKind(args);
  if (isSimulationCommand(stored, rules, kind)) {
    const decided = await decideInLiveRoom(ctx, args, stored, games);
    if (decided !== null) return decided;
  }
  if (isDoTurnCommand(stored, rules, kind)) {
    const decided = await askRoom(ctx, args, stored, games);
    if (decided !== null) return decided;
  }
  if (!isMatchIntentKind(kind) && isRoomAuthoritativeGame(stored, rules)) {
    const current = await roomAuthoritativeGame(ctx, stored, deciding);
    if (current !== null) {
      return {
        game: await deciding.decide(
          current,
          ctx.env.actorId,
          deciding.nowMs,
          ctx.tx
        ),
        decidedInRoom: false,
      };
    }
  }
  return null;
}

function isPartOfEndedGame(
  decided: MultiplayerGame,
  ended: MultiplayerGame,
  kind: GameCommandInput['kind']
): boolean {
  if (kind !== 'move')
    return decided.outcome === ended.outcome && decided.reason === ended.reason;
  return (
    decided.revision <= ended.revision && pgnExtends(decided.pgn, ended.pgn)
  );
}

function resolveDecidedRoom(
  decision: CommandDecision,
  stored: MultiplayerGame,
  kind: GameCommandInput['kind']
): CommandDecision | undefined {
  const decided = decision.game;
  if (stored.outcome !== 'ongoing') {
    return isPartOfEndedGame(decided, stored, kind)
      ? { game: stored, decidedInRoom: true }
      : undefined;
  }
  const forward =
    decided.outcome !== 'ongoing' || decided.revision >= stored.revision;
  return decided.id === stored.id && forward ? decision : undefined;
}

async function followRoom(
  decision: CommandDecision,
  ctx: MutationCtx,
  stored: MultiplayerGame
): Promise<CommandDecision> {
  const { game } = decision;
  const rooms = ctx.env.rooms;
  if (
    rooms === undefined ||
    stored.outcome !== 'ongoing' ||
    game === stored ||
    game.outcome !== 'ongoing' ||
    game.revision !== stored.revision
  )
    return decision;
  const shown = matchRoomGame(await rooms.read(matchRoomTopic(stored.id)));
  if (
    shown === null ||
    shown.id !== stored.id ||
    shown.revision < stored.revision
  )
    return decision;
  return { ...decision, recorded: multiplayerGameFromRoom(shown) };
}

async function resolveAuthoritativeRoom(input: {
  readonly current: MultiplayerGame;
  readonly ctx: MutationCtx;
  readonly stored: MultiplayerGame;
  readonly nowMs: number;
  readonly decide: GameDecision;
}): Promise<CommandDecision | undefined> {
  const { current, stored, ctx, nowMs, decide } = input;
  const advanced =
    current.outcome !== 'ongoing' || current.revision > stored.revision;
  if (stored.outcome !== 'ongoing' || current.id !== stored.id || !advanced) {
    return undefined;
  }
  return {
    game: await decide(current, ctx.env.actorId, nowMs, ctx.tx),
    decidedInRoom: false,
  };
}

export async function resolvePreparedDecision(input: {
  readonly prepared: PreparedGameCommand | undefined;
  readonly kind: GameCommandInput['kind'];
  readonly ctx: MutationCtx;
  readonly stored: MultiplayerGame;
  readonly nowMs: number;
  readonly decide: GameDecision;
}): Promise<CommandDecision | undefined> {
  const roomDecision = input.prepared?.roomDecision;
  if (roomDecision === undefined) return undefined;
  if (roomDecision.kind === 'error') {
    if (input.stored.outcome !== 'ongoing') return undefined;
    throw roomDecision.error;
  }
  if (roomDecision.kind === 'decided') {
    const decided = resolveDecidedRoom(
      roomDecision.decision,
      input.stored,
      input.kind
    );
    return decided === undefined
      ? undefined
      : followRoom(decided, input.ctx, input.stored);
  }
  return resolveAuthoritativeRoom({
    current: roomDecision.game,
    ctx: input.ctx,
    stored: input.stored,
    nowMs: input.nowMs,
    decide: input.decide,
  });
}
