import { requireInMutationSnapshot } from '@libs/permissions-shared-ts/mutation-permission-snapshot';
import type { AppGrantKey } from '@libs/permissions-shared-ts/permission-catalog';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { readSpaceMembership } from '@libs/spaces-shared-ts/stored-space-presence';
import type {
  MutationCtx,
  MutationDb,
  MutationReadAheadAuth,
} from '@pkgs/sync-engine-shared-ts/mutations-types';
import { finishWriteWave } from '@pkgs/sync-engine-shared-ts/predicted-write';
import {
  requireTurnGames,
  type TurnGames,
} from '@pkgs/turn-game-shared-ts/game-rules';
import * as z from 'zod';
import {
  type CommandDecision,
  commandKind,
  type DeviceControlCheck,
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
import {
  MultiplayerGameRepository,
  readMultiplayerCommandReceipt,
} from './game-repository';
import type { MultiplayerGame } from './game-state';
import {
  tryReplayEndedLiveMatchCommand,
  tryRunLiveMatchCommand,
} from './live-match-command';
import { isMatchIntentKind } from './match-intent';
import { matchTurnLimit } from './match-turn-limit';
import { encodeTurnTime, settleMultiplayerClock } from './multiplayer-clock';
import { multiplayerSpaceControl } from './multiplayer-device-control';
import { multiplayerPeople } from './multiplayer-roster';
import {
  readParticipantGameRow,
  requireMultiplayerParticipant,
  requireMultiplayerParticipantGame,
} from './multiplayer-space-access';
import { prefetchMultiplayerTopics } from './multiplayer-topics';
import {
  readPreparedGameCommand,
  resolvePreparedDecision,
} from './prepare-game-command';

export const gameCommandArgs = z.object({
  spaceId: z.string().min(1),
  gameId: z.string().min(1),
  requestId: z.string().min(1),
  spaceControl: multiplayerSpaceControl.optional(),
});

export type GameCommandArgs = z.infer<typeof gameCommandArgs>;
export type { GameCommandInput, GameDecision };

export function readGameCommandAhead(
  tx: MutationDb,
  args: Pick<GameCommandArgs, 'spaceId' | 'gameId' | 'requestId'>,
  auth: MutationReadAheadAuth | undefined
): void {
  void readParticipantGameRow(tx, args.spaceId, args.gameId);
  if (auth === undefined) return;
  void readSpaceMembership(tx, args.spaceId, {
    memberId: auth.actorId,
    accountId: auth.accountId,
    deviceId: auth.deviceId,
  }).catch(() => undefined);
  void readMultiplayerCommandReceipt(tx, auth.actorId, args.requestId);
}

export function gameCommandPrefetchTopics(
  args: Pick<GameCommandArgs, 'gameId'>,
  auth: MutationReadAheadAuth
) {
  return [
    {
      table: 'chess_multiplayer_games',
      row: { id: args.gameId },
      dependsOnTables: ['spaces', 'chess_multiplayer_players'],
      match: (row: Readonly<Record<string, unknown>>) =>
        row['id'] === args.gameId,
    },
    {
      table: 'chess_multiplayer_commands',
      row: { owner_id: auth.actorId },
      match: (row: Readonly<Record<string, unknown>>) =>
        row['owner_id'] === auth.actorId,
    },
  ] as const;
}

type Deciding = {
  readonly nowMs: number;
  readonly rules: TurnGames;
  readonly decide: GameDecision;
};

async function decideInRecord(
  ctx: MutationCtx,
  args: GameCommandInput,
  stored: MultiplayerGame,
  { nowMs, rules, decide }: Deciding
): Promise<MultiplayerGame> {
  const game = settleMultiplayerClock(stored, nowMs, rules);
  if (
    game !== stored &&
    game.outcome !== 'ongoing' &&
    (args.kind === 'abort' || args.kind === 'resign')
  )
    return game;
  return decide(game, ctx.env.actorId, nowMs, ctx.tx);
}

async function decideCommand(
  ctx: MutationCtx,
  args: GameCommandInput,
  stored: MultiplayerGame,
  deciding: Deciding
): Promise<CommandDecision> {
  const { rules } = deciding;
  requirePlayableSeat(stored, args.kind, ctx.env.actorId);
  const kind = commandKind(args);
  if (isSimulationCommand(stored, rules, kind))
    return decideInLiveRoom(ctx, args, stored);
  if (ctx.env.rooms !== undefined && isDoTurnCommand(stored, rules, kind)) {
    const intent = await liveIntent(ctx, args, stored);
    const decided =
      stored.outcome === 'ongoing'
        ? await tryRunLiveMatchCommand(
            ctx.env.rooms,
            stored,
            intent,
            args.requestId
          )
        : await tryReplayEndedLiveMatchCommand(
            ctx.env.rooms,
            stored,
            intent,
            args.requestId
          );
    if (decided !== null)
      return {
        game: stored.outcome === 'ongoing' ? decided : stored,
        decidedInRoom: true,
      };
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
  return {
    game: await decideInRecord(ctx, args, stored, deciding),
    decidedInRoom: false,
  };
}

async function assertDeviceControl(
  check: DeviceControlCheck | undefined
): Promise<void> {
  if (check === undefined) return;
  const result = await check;
  if (!result.ok) throw result.error;
}

function alreadySettled(
  command: GameCommandInput,
  stored: MultiplayerGame,
  rules: TurnGames
): boolean {
  return command.kind === 'settle' && matchTurnLimit(stored, rules) !== null;
}

function onlyWitnessedTheEnd(args: {
  readonly command: GameCommandInput;
  readonly stored: MultiplayerGame;
  readonly decision: CommandDecision;
  readonly nowMs: number;
  readonly rules: TurnGames;
}): boolean {
  const { command, stored, decision, nowMs, rules } = args;
  return (
    command.kind === 'settle' &&
    decision.decidedInRoom &&
    stored.outcome === 'ongoing' &&
    decision.game.outcome !== 'ongoing' &&
    matchTurnLimit(stored, rules) === null &&
    settleMultiplayerClock(stored, nowMs, rules).outcome === 'ongoing'
  );
}

async function persistGameCommand(args: {
  readonly ctx: MutationCtx;
  readonly command: GameCommandInput;
  readonly repository: MultiplayerGameRepository;
  readonly stored: MultiplayerGame;
  readonly decision: CommandDecision;
  readonly nowMs: number;
  readonly rules: TurnGames;
}): Promise<void> {
  const { ctx, command, repository, stored, decision, nowMs, rules } = args;
  const { game: decided, decidedInRoom } = decision;
  const ended = stored.outcome === 'ongoing' && decided.outcome !== 'ongoing';
  const turnTime =
    command.kind === 'move' && rules.turnsForPosition(stored.fen)
      ? encodeTurnTime(stored, decided)
      : undefined;
  const witnessed = onlyWitnessedTheEnd({
    command,
    stored,
    decision,
    nowMs,
    rules,
  });
  const remembered = () =>
    witnessed
      ? Promise.resolve()
      : repository.remember(
          ctx.env.actorId,
          command.requestId,
          command.gameId,
          command.kind
        );
  if (
    decided === stored &&
    (stored.outcome !== 'ongoing' || alreadySettled(command, stored, rules))
  ) {
    await remembered();
    return;
  }
  const writes = Promise.all([
    repository.save(stored, decided, nowMs, {
      server: true,
      decidedInRoom,
      publish: ctx.env,
      turnTime,
    }),
    remembered(),
    ...(ended
      ? [prefetchMultiplayerTopics(ctx.tx, multiplayerPeople(stored))]
      : []),
  ]);
  await (!ended && decided.outcome === 'ongoing'
    ? finishWriteWave(ctx.tx, writes)
    : writes);
}

export async function runGameCommand(
  ctx: MutationCtx,
  args: GameCommandInput,
  decide: GameDecision,
  permission: AppGrantKey = PERMISSION.gameMultiplayerPlay
): Promise<void> {
  const serverNow = ctx.env.serverNow;
  if (serverNow === undefined) {
    const permissions = await requireMultiplayerParticipant(ctx, args);
    requireInMutationSnapshot(permissions, permission);
    return;
  }
  const nowMs = serverNow().getTime();
  const prepared = readPreparedGameCommand(ctx.prepared);
  const repository = new MultiplayerGameRepository(ctx.tx);
  const receiptP = repository.readReceipt(ctx.env.actorId, args.requestId);
  const deviceControlP =
    prepared?.deviceControl !== undefined
      ? Promise.resolve(prepared.deviceControl)
      : startDeviceControlCheck(ctx, args, receiptP);
  const [{ permissions, game: stored }, receipt] = await Promise.all([
    requireMultiplayerParticipantGame(ctx, args),
    receiptP,
  ]);
  requireInMutationSnapshot(permissions, permission);
  if (repository.checkReceipt(receipt, args.gameId, args.kind)) return;
  await assertDeviceControl(deviceControlP);
  if (args.kind === 'settle' && stored.outcome !== 'ongoing') return;
  requirePlayableSeat(stored, args.kind, ctx.env.actorId);
  const rules = requireTurnGames(ctx.env);
  const decision =
    (await resolvePreparedDecision({ prepared, ctx, stored, nowMs, decide })) ??
    (await decideCommand(ctx, args, stored, { nowMs, rules, decide }));
  await persistGameCommand({
    ctx,
    command: args,
    repository,
    stored,
    decision,
    nowMs,
    rules,
  });
}
