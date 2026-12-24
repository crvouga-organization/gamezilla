import type { SqlTx } from '@pkgs/sql-client-root-shared-ts/interface';
import type { MutationCtx } from '@pkgs/sync-engine-shared-ts/mutations-types';
import { MutationError } from '@pkgs/sync-engine-shared-ts/mutations-types';
import type { TurnGames } from '@pkgs/turn-game-shared-ts/game-rules';
import type { MultiplayerGame } from './game-state';
import { runLiveMatchCommand } from './live-match-command';
import {
  isDoAuthoritativeTurnGame,
  isMatchIntentKind,
  type MatchDecision,
  multiplayerGameFromRoom,
} from './match-intent';
import { matchRoomGame, matchRoomTopic } from './match-room';
import { computerPlays } from './match-turn-limit';
import { settleMultiplayerClock } from './multiplayer-clock';
import {
  type MultiplayerControlArgs,
  requireMultiplayerDeviceControl,
} from './multiplayer-device-control';
import { readMultiplayerSetups } from './multiplayer-setup';

export type GameCommandBaseArgs = {
  readonly spaceId: string;
  readonly gameId: string;
  readonly requestId: string;
  readonly spaceControl?: MultiplayerControlArgs['spaceControl'];
};

export type GameCommandInput = GameCommandBaseArgs &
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

export type GameDecision = (
  game: MultiplayerGame,
  actorId: string,
  nowMs: number,
  tx: SqlTx
) => MultiplayerGame | Promise<MultiplayerGame>;

export type CommandDecision = {
  readonly game: MultiplayerGame;
  readonly decidedInRoom: boolean;
};

export type DeviceControlResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly error: unknown };

export type DeviceControlCheck = Promise<DeviceControlResult>;

export async function liveIntent(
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

export function commandKind(args: GameCommandInput): string {
  return args.kind === 'settle' ? 'sync' : args.kind;
}

export function isSimulationCommand(
  stored: MultiplayerGame,
  rules: TurnGames,
  kind: string
): boolean {
  return (
    isMatchIntentKind(kind) &&
    rules.simulation(rules.forPosition(stored.fen).id) !== undefined
  );
}

export function isDoTurnCommand(
  stored: MultiplayerGame,
  rules: TurnGames,
  kind: string
): boolean {
  return isMatchIntentKind(kind) && isDoAuthoritativeTurnGame(stored, rules);
}

const SEATED_COMMANDS: ReadonlySet<GameCommandInput['kind']> = new Set<
  GameCommandInput['kind']
>(['abort', 'resign', 'offer-draw', 'accept-draw', 'decline-draw']);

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

export async function decideInLiveRoom(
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

export function isRoomAuthoritativeGame(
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

export async function roomAuthoritativeGame(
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

export function startDeviceControlCheck(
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
