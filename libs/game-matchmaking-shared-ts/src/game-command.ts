import { requireInMutationSnapshot } from '@libs/permissions-shared-ts/mutation-permission-snapshot';
import type { AppGrantKey } from '@libs/permissions-shared-ts/permission-catalog';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { readSpaceMembership } from '@libs/spaces-shared-ts/stored-space-presence';
import type { SqlTx } from '@pkgs/sql-client-root-shared-ts/interface';
import type {
  MutationCtx,
  MutationDb,
  MutationReadAheadAuth,
} from '@pkgs/sync-engine-shared-ts/mutations-types';
import { MutationError } from '@pkgs/sync-engine-shared-ts/mutations-types';
import { finishWriteWave } from '@pkgs/sync-engine-shared-ts/predicted-write';
import {
  requireTurnGames,
  type TurnGames,
} from '@pkgs/turn-game-shared-ts/game-rules';
import * as z from 'zod';
import {
  MultiplayerGameRepository,
  readMultiplayerCommandReceipt,
} from './game-repository';
import type { MultiplayerGame } from './game-state';
import {
  runLiveMatchCommand,
  tryReplayEndedLiveMatchCommand,
  tryRunLiveMatchCommand,
} from './live-match-command';
import {
  isDoAuthoritativeTurnGame,
  isMatchIntentKind,
  type MatchDecision,
  multiplayerGameFromRoom,
} from './match-intent';
import { matchRoomGame, matchRoomTopic } from './match-room';
import { computerPlays, matchTurnLimit } from './match-turn-limit';
import { encodeTurnTime, settleMultiplayerClock } from './multiplayer-clock';
import {
  multiplayerSpaceControl,
  requireMultiplayerDeviceControl,
} from './multiplayer-device-control';
import { multiplayerPeople } from './multiplayer-roster';
import { readMultiplayerSetups } from './multiplayer-setup';
import {
  readParticipantGameRow,
  requireMultiplayerParticipant,
  requireMultiplayerParticipantGame,
} from './multiplayer-space-access';
import { prefetchMultiplayerTopics } from './multiplayer-topics';

export const gameCommandArgs = z.object({
  spaceId: z.string().min(1),
  gameId: z.string().min(1),
  requestId: z.string().min(1),
  spaceControl: multiplayerSpaceControl.optional(),
});

export type GameCommandArgs = z.infer<typeof gameCommandArgs>;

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
export type GameCommandInput = GameCommandArgs &
  (
    | { readonly kind: 'move'; readonly revision: number; readonly uci: string }
    | {
        readonly kind:
          | 'setup'
          | 'abort'
          | 'resign'
          | 'offer-draw'
          | 'accept-draw'
          | 'decline-draw'
          | 'claim-win'
          | 'take-seat-back'
          | 'settle';
      }
  );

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

export type GameDecision = (
  game: MultiplayerGame,
  actorId: string,
  nowMs: number,
  tx: SqlTx
) => MultiplayerGame | Promise<MultiplayerGame>;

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

function requireGameNotPaused(stored: MultiplayerGame): void {
  if (stored.outcome === 'ongoing' && stored.paused_at_ms !== null)
    throw new MutationError(
      'CHESS_PLAY_UNAVAILABLE',
      'Multiplayer game is temporarily unavailable.'
    );
}

const SEATED_COMMANDS: ReadonlySet<GameCommandInput['kind']> = new Set<
  GameCommandInput['kind']
>(['abort', 'resign', 'offer-draw', 'accept-draw', 'decline-draw']);

function requireOwnSeat(
  stored: MultiplayerGame,
  kind: GameCommandInput['kind'],
  actorId: string
): void {
  if (SEATED_COMMANDS.has(kind) && computerPlays(stored, actorId))
    throw new MutationError(
      'CHESS_SEAT_LEFT',
      'A computer player is already playing your side.'
    );
}

type CommandDecision = {
  readonly game: MultiplayerGame;
  readonly decidedInRoom: boolean;
};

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

async function decideInLiveRoom(
  ctx: MutationCtx,
  args: GameCommandInput,
  stored: MultiplayerGame
): Promise<CommandDecision> {
  const rooms = ctx.env.rooms;
  if (rooms === undefined)
    throw new Error('live matches require the injected room service');
  const game = await runLiveMatchCommand(
    rooms,
    stored,
    await liveIntent(ctx, args, stored),
    args.requestId
  );
  return {
    game: stored.outcome === 'ongoing' ? game : stored,
    decidedInRoom: true,
  };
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

function currentRoomGame(
  roomGame: MultiplayerGame,
  stored: MultiplayerGame,
  { nowMs, rules }: Pick<Deciding, 'nowMs' | 'rules'>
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
  deciding: Pick<Deciding, 'nowMs' | 'rules'>
): Promise<MultiplayerGame | null> {
  if (stored.outcome !== 'ongoing' || ctx.env.rooms === undefined) return null;
  const shown = matchRoomGame(
    await ctx.env.rooms.read(matchRoomTopic(stored.id))
  );
  if (shown === null || shown.id !== stored.id) return null;
  return currentRoomGame(multiplayerGameFromRoom(shown), stored, deciding);
}

async function decideCommand(
  ctx: MutationCtx,
  args: GameCommandInput,
  stored: MultiplayerGame,
  deciding: Deciding
): Promise<CommandDecision> {
  const { rules } = deciding;
  requireOwnSeat(stored, args.kind, ctx.env.actorId);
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

type DeviceControlCheck = Promise<
  { readonly ok: true } | { readonly ok: false; readonly error: unknown }
>;

function startDeviceControlCheck(
  ctx: MutationCtx,
  args: GameCommandInput,
  receiptP: Promise<unknown>
): DeviceControlCheck | undefined {
  if (args.kind === 'settle') return undefined;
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
  const repository = new MultiplayerGameRepository(ctx.tx);
  const receiptP = repository.readReceipt(ctx.env.actorId, args.requestId);
  const deviceControlP = startDeviceControlCheck(ctx, args, receiptP);
  const [{ permissions, game: stored }, receipt] = await Promise.all([
    requireMultiplayerParticipantGame(ctx, args),
    receiptP,
  ]);
  requireInMutationSnapshot(permissions, permission);
  if (repository.checkReceipt(receipt, args.gameId, args.kind)) return;
  await assertDeviceControl(deviceControlP);
  if (args.kind === 'settle' && stored.outcome !== 'ongoing') return;
  requireGameNotPaused(stored);
  const rules = requireTurnGames(ctx.env);
  const decision = await decideCommand(ctx, args, stored, {
    nowMs,
    rules,
    decide,
  });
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
