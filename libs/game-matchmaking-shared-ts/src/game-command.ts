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
import { runLiveMatchCommand } from './live-match-command';
import { isMatchIntentKind, type MatchDecision } from './match-intent';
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
  });
  void readMultiplayerCommandReceipt(tx, auth.actorId, args.requestId);
}

export const gameCommandArgs = z.object({
  spaceId: z.string().min(1),
  gameId: z.string().min(1),
  requestId: z.string().min(1),
  spaceControl: multiplayerSpaceControl.optional(),
});

export type GameCommandArgs = z.infer<typeof gameCommandArgs>;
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

function isLiveCommand(
  stored: MultiplayerGame,
  rules: TurnGames,
  kind: string
): boolean {
  return (
    rules.simulation(rules.forPosition(stored.fen).id) !== undefined &&
    isMatchIntentKind(kind)
  );
}

function requireGameNotPaused(stored: MultiplayerGame): void {
  if (stored.outcome === 'ongoing' && stored.paused_at_ms !== null)
    throw new MutationError(
      'CHESS_PLAY_UNAVAILABLE',
      'Multiplayer game is temporarily unavailable.'
    );
}

async function decideCommand(
  ctx: MutationCtx,
  args: GameCommandInput,
  stored: MultiplayerGame,
  deciding: {
    readonly nowMs: number;
    readonly rules: TurnGames;
    readonly decide: GameDecision;
  }
): Promise<MultiplayerGame> {
  const { nowMs, rules, decide } = deciding;
  if (!isLiveCommand(stored, rules, commandKind(args))) {
    const game = settleMultiplayerClock(stored, nowMs, rules);
    if (
      game !== stored &&
      game.outcome !== 'ongoing' &&
      (args.kind === 'abort' || args.kind === 'resign')
    )
      return game;
    return decide(game, ctx.env.actorId, nowMs, ctx.tx);
  }
  const rooms = ctx.env.rooms;
  if (rooms === undefined)
    throw new Error('live matches require the injected room service');
  return runLiveMatchCommand(
    rooms,
    stored,
    await liveIntent(ctx, args, stored),
    args.requestId
  );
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
  const decided = await decideCommand(ctx, args, stored, {
    nowMs,
    rules,
    decide,
  });
  const turnTime =
    args.kind === 'move' && rules.turnsForPosition(stored.fen)
      ? encodeTurnTime(stored, decided)
      : undefined;
  await Promise.all([
    repository.save(stored, decided, nowMs, {
      server: true,
      publish: ctx.env,
      turnTime,
    }),
    repository.remember(
      ctx.env.actorId,
      args.requestId,
      args.gameId,
      args.kind
    ),
    prefetchMultiplayerTopics(ctx.tx, multiplayerPeople(stored)),
  ]);
}
