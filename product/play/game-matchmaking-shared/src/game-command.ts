import type {
  MutationCtx,
  MutationDb,
  MutationReadAheadAuth,
} from '@platform/sync-engine-shared/mutations-types';
import { finishWriteWave } from '@platform/sync-engine-shared/predicted-write';
import {
  requireTurnGames,
  type TurnGames,
} from '@platform/turn-game-shared/game-rules';
import { prefetchMultiplayerTopics } from '@product/match-projection-shared/multiplayer-topics';
import { requireInMutationSnapshot } from '@product/permissions-shared/mutation-permission-snapshot';
import type { AppGrantKey } from '@product/permissions-shared/permission-catalog';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { readSpaceMembership } from '@product/space-membership-shared/stored-space-presence';
import * as z from 'zod';
import { hasComeTrue } from './game-decisions';
import {
  MultiplayerGameRepository,
  readMultiplayerCommandReceipt,
} from './game-repository';
import type { MultiplayerGame } from './game-state';
import { matchTurnLimit } from './match-turn-limit';
import { encodeTurnTime, settleMultiplayerClock } from './multiplayer-clock';
import {
  multiplayerSpaceControl,
  readStandaloneDeviceControl,
  readStandaloneSeatControls,
} from './multiplayer-device-control';
import { multiplayerPeople } from './multiplayer-roster';
import {
  readParticipantGameRow,
  requireMultiplayerParticipant,
  requireMultiplayerParticipantGame,
} from './multiplayer-space-access';
import {
  type CommandDecision,
  type DeviceControlCheck,
  decideLiveRoomCommand,
  type GameCommandInput,
  type GameDecision,
  readPreparedGameCommand,
  requirePlayableSeat,
  resolvePreparedDecision,
  startDeviceControlCheck,
} from './prepare-game-command';

export const gameCommandArgs = z.object({
  spaceId: z.string().min(1).optional(),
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
  const retryOwners = readPreparedGameCommand(auth?.prepared)?.retryOwners;
  if (retryOwners !== undefined)
    void readStandaloneSeatControls(tx, retryOwners, 'retry');
  if (args.spaceId === undefined) {
    if (auth === undefined) return;
    void readParticipantGameRow(tx, undefined, args.gameId, auth.actorId);
    void readMultiplayerCommandReceipt(tx, auth.actorId, args.requestId);
    void readStandaloneDeviceControl(tx, auth.actorId).catch(() => undefined);
    return;
  }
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
  args: Pick<GameCommandArgs, 'gameId' | 'spaceId'>,
  auth: MutationReadAheadAuth
) {
  return [
    {
      table: 'chess_multiplayer_games',
      row: { id: args.gameId },
      dependsOnTables:
        args.spaceId === undefined
          ? (['chess_multiplayer_players'] as const)
          : (['spaces', 'chess_multiplayer_players'] as const),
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
  if (hasComeTrue(args.kind, stored, ctx.env.actorId)) return stored;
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
  requirePlayableSeat(stored, args.kind, ctx.env.actorId);
  const live = await decideLiveRoomCommand(ctx, args, stored, deciding);
  if (live !== null) return live;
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

function recordedGame(decision: CommandDecision): MultiplayerGame {
  return decision.recorded ?? decision.game;
}

function announcedGame(decision: CommandDecision): MultiplayerGame | undefined {
  if (decision.recorded === undefined || decision.game.outcome !== 'ongoing')
    return undefined;
  return decision.game;
}

function unchangedSave(
  stored: MultiplayerGame,
  decision: CommandDecision,
  command: GameCommandInput,
  rules: TurnGames
): boolean {
  const recorded = recordedGame(decision);
  return (
    recorded === stored &&
    decision.game === stored &&
    (stored.outcome !== 'ongoing' || alreadySettled(command, stored, rules))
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
  const recorded = recordedGame(decision);
  const ended = stored.outcome === 'ongoing' && recorded.outcome !== 'ongoing';
  const witnessed = onlyWitnessedTheEnd({
    command,
    stored,
    decision: { ...decision, game: recorded },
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
  if (unchangedSave(stored, decision, command, rules)) {
    await remembered();
    return;
  }
  const announce = announcedGame(decision);
  const turnTime =
    command.kind === 'move' && rules.turnsForPosition(stored.fen)
      ? encodeTurnTime(stored, recorded)
      : undefined;
  const writes = Promise.all([
    repository.save(stored, recorded, nowMs, {
      server: true,
      decidedInRoom: decision.decidedInRoom,
      publish: ctx.env,
      turnTime,
      ...(announce === undefined ? {} : { announce }),
    }),
    remembered(),
    ...(ended
      ? [prefetchMultiplayerTopics(ctx.tx, multiplayerPeople(stored))]
      : []),
  ]);
  await (!ended && recorded.outcome === 'ongoing'
    ? finishWriteWave(ctx.tx, writes)
    : writes);
}

async function hydrateArchivedMoveTarget(
  ctx: MutationCtx,
  kind: GameCommandInput['kind'],
  stored: MultiplayerGame
): Promise<MultiplayerGame> {
  if (kind !== 'move' || stored.outcome === 'ongoing' || stored.pgn !== '')
    return stored;
  const { hydrateSettledGamePgn } = await import(
    '@product/match-history-shared/match-history-archive'
  );
  return hydrateSettledGamePgn(ctx.tx, stored);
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
  const [{ permissions, game: rawStored }, receipt] = await Promise.all([
    requireMultiplayerParticipantGame(ctx, args),
    receiptP,
  ]);
  requireInMutationSnapshot(permissions, permission);
  if (repository.checkReceipt(receipt, args.gameId, args.kind)) return;
  await assertDeviceControl(deviceControlP);
  if (args.kind === 'settle' && rawStored.outcome !== 'ongoing') return;
  const stored = await hydrateArchivedMoveTarget(ctx, args.kind, rawStored);
  requirePlayableSeat(stored, args.kind, ctx.env.actorId);
  const rules = requireTurnGames(ctx.env);
  const decision =
    (await resolvePreparedDecision({
      prepared,
      kind: args.kind,
      ctx,
      stored,
      nowMs,
      decide,
    })) ?? (await decideCommand(ctx, args, stored, { nowMs, rules, decide }));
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
