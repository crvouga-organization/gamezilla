import { requireInMutationSnapshot } from '@libs/permissions-shared-ts/mutation-permission-snapshot';
import type { AppGrantKey } from '@libs/permissions-shared-ts/permission-catalog';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import type { MutationCtx } from '@pkgs/sync-engine-shared-ts/mutations-types';
import { MutationError } from '@pkgs/sync-engine-shared-ts/mutations-types';
import { requireTurnGames } from '@pkgs/turn-game-shared-ts/game-rules';
import {
  type CommandDecision,
  commandKind,
  type DeviceControlResult,
  decideInLiveRoom,
  type GameCommandInput,
  type GameDecision,
  isDoTurnCommand,
  isRoomAuthoritativeGame,
  isSimulationCommand,
  liveIntent,
  requirePlayableSeat,
  roomAuthoritativeGame,
  startDeviceControlCheck,
} from './game-command-live';
import { MultiplayerGameRepository } from './game-repository';
import type { MultiplayerGame } from './game-state';
import {
  tryReplayEndedLiveMatchCommand,
  tryRunLiveMatchCommand,
} from './live-match-command';
import { isMatchIntentKind } from './match-intent';
import { requireMultiplayerParticipantGame } from './multiplayer-space-access';

type PreparedRoomDecision =
  | { readonly kind: 'decided'; readonly decision: CommandDecision }
  | { readonly kind: 'error'; readonly error: MutationError }
  | { readonly kind: 'authoritative'; readonly game: MultiplayerGame };

export type PreparedGameCommand = {
  readonly deviceControl: DeviceControlResult | undefined;
  readonly roomDecision?: PreparedRoomDecision;
};

const PREPARED_COMMANDS = new WeakMap<object, PreparedGameCommand>();

export function readPreparedGameCommand(
  value: unknown
): PreparedGameCommand | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  return PREPARED_COMMANDS.get(value);
}

function preparedResult(
  deviceControl: DeviceControlResult | undefined,
  roomDecision?: PreparedRoomDecision
): object {
  const token = {};
  PREPARED_COMMANDS.set(token, {
    deviceControl,
    ...(roomDecision === undefined ? {} : { roomDecision }),
  });
  return token;
}

async function prepareDoTurnDecision(
  ctx: MutationCtx,
  args: GameCommandInput,
  stored: MultiplayerGame
): Promise<PreparedRoomDecision | undefined> {
  const rooms = ctx.env.rooms;
  if (rooms === undefined) return undefined;
  const intent = await liveIntent(ctx, args, stored);
  try {
    const decided =
      stored.outcome === 'ongoing'
        ? await tryRunLiveMatchCommand(rooms, stored, intent, args.requestId)
        : await tryReplayEndedLiveMatchCommand(
            rooms,
            stored,
            intent,
            args.requestId
          );
    if (decided === null) return undefined;
    return {
      kind: 'decided',
      decision: {
        game: stored.outcome === 'ongoing' ? decided : stored,
        decidedInRoom: true,
      },
    };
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
  const kind = commandKind(args);
  if (isSimulationCommand(stored, rules, kind)) {
    try {
      const decision = await decideInLiveRoom(ctx, args, stored);
      return { kind: 'decided', decision };
    } catch (error) {
      if (error instanceof MutationError) return { kind: 'error', error };
      throw error;
    }
  }
  if (isDoTurnCommand(stored, rules, kind)) {
    return prepareDoTurnDecision(ctx, args, stored);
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
    await deviceControlP?.catch(() => undefined);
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
  try {
    requirePlayableSeat(stored, args.kind, actorId);
    return true;
  } catch (error) {
    if (error instanceof MutationError) return false;
    throw error;
  }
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
  const { repository, stored, receipt, deviceControlP } = loaded;
  if (repository.checkReceipt(receipt, args.gameId, args.kind)) {
    await deviceControlP?.catch(() => undefined);
    return preparedResult({ ok: true });
  }
  const deviceControl =
    deviceControlP === undefined ? undefined : await deviceControlP;
  if (deviceControl !== undefined && !deviceControl.ok) {
    return preparedResult(deviceControl);
  }
  if (!isPlayableForPrepare(stored, args, ctx.env.actorId)) {
    return preparedResult(deviceControl);
  }
  const roomDecision = await prepareRoomDecision(
    ctx,
    args,
    stored,
    serverNow().getTime()
  );
  return preparedResult(deviceControl, roomDecision);
}

function resolveDecidedRoom(
  decision: CommandDecision,
  stored: MultiplayerGame
): CommandDecision | undefined {
  if (stored.outcome !== 'ongoing') {
    return { game: stored, decidedInRoom: true };
  }
  const decided = decision.game;
  const forward =
    decided.outcome !== 'ongoing' || decided.revision >= stored.revision;
  return decided.id === stored.id && forward ? decision : undefined;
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
  readonly ctx: MutationCtx;
  readonly stored: MultiplayerGame;
  readonly nowMs: number;
  readonly decide: GameDecision;
}): Promise<CommandDecision | undefined> {
  const roomDecision = input.prepared?.roomDecision;
  if (roomDecision === undefined) return undefined;
  if (roomDecision.kind === 'error') throw roomDecision.error;
  if (roomDecision.kind === 'decided') {
    return resolveDecidedRoom(roomDecision.decision, input.stored);
  }
  return resolveAuthoritativeRoom({
    current: roomDecision.game,
    ctx: input.ctx,
    stored: input.stored,
    nowMs: input.nowMs,
    decide: input.decide,
  });
}
