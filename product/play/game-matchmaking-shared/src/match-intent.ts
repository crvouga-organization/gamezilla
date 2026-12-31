import { createMessageNamespace } from '@platform/message-shared/message';
import { ROOM_SERVICE_IDENTITY } from '@platform/room-shared/service-identity';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import * as z from 'zod';
import { playMultiplayerMove } from './game';
import {
  abortGame,
  acceptDraw,
  claimDraw,
  claimWin,
  declineDraw,
  offerDraw,
  resignGame,
  withdrawFromGame,
} from './game-decisions';
import type { MultiplayerGame } from './game-state';
import type { MatchPresence } from './match-presence';
import type { MatchRoomGame } from './match-room';
import { multiplayerHandsRules } from './multiplayer-hands';
import { multiplayerSideOf } from './multiplayer-roster';

const simpleKinds = z.enum([
  'abort',
  'resign',
  'withdraw',
  'offer-draw',
  'accept-draw',
  'decline-draw',
  'claim-win',
  'claim-draw',
  'sync',
]);
const simpleDecision = z.object({ kind: simpleKinds });
const moveDecision = z.object({
  kind: z.literal('move'),
  revision: z.number().int().nonnegative(),
  uci: z.string().min(1).max(256),
  setups: z
    .object({ white: z.string(), black: z.string() })
    .strict()
    .nullable(),
});
const actor = {
  gameId: z.string().min(1),
  actorId: z.string().min(1),
  savedRevision: z.number().int().nonnegative().optional(),
};
const intentSchema = z.discriminatedUnion('kind', [
  simpleDecision.extend(actor).strict(),
  moveDecision.extend(actor).strict(),
]);
export const MATCH_NOT_IN_ROOM = 'CHESS_GAME_UNAVAILABLE';
export const MATCH_ROOM_BEHIND = 'CHESS_ROOM_BEHIND';

export type MatchDecision =
  | z.infer<typeof simpleDecision>
  | z.infer<typeof moveDecision>;
export type MatchIntent = z.infer<typeof intentSchema>;
export function isMatchIntentKind(value: string): value is MatchIntent['kind'] {
  return value === 'move' || simpleKinds.safeParse(value).success;
}
export const DecideMultiplayerGame = createMessageNamespace('game-match')(
  'decide',
  (value): value is MatchIntent => intentSchema.safeParse(value).success
);

function requireIntentParticipant(
  game: MultiplayerGame,
  intent: MatchIntent
): void {
  const isPlayer = multiplayerSideOf(game, intent.actorId) !== null;
  const isRoomService =
    intent.kind === 'sync' && intent.actorId === ROOM_SERVICE_IDENTITY;
  if (game.id !== intent.gameId || (!isPlayer && !isRoomService))
    throw new MutationError(
      'CHESS_GAME_UNAVAILABLE',
      'No multiplayer game is available to you.'
    );
}

type MatchIntentContext = {
  readonly started: boolean;
  readonly nowMs: number;
  readonly rules: TurnGames;
  readonly presence?: MatchPresence;
};

function decideClaim(
  game: MultiplayerGame,
  { kind, actorId }: Pick<MatchIntent, 'kind' | 'actorId'>,
  { presence = {}, nowMs, rules }: MatchIntentContext
): MultiplayerGame {
  return kind === 'claim-win'
    ? claimWin(game, actorId, { presence, nowMs, rules })
    : claimDraw(game, actorId, { presence, nowMs });
}

const DRAW_DECISIONS = {
  'offer-draw': offerDraw,
  'accept-draw': acceptDraw,
  'decline-draw': declineDraw,
} as const;

export function decideMatchIntent(
  game: MultiplayerGame,
  intent: MatchIntent,
  context: MatchIntentContext
): MultiplayerGame {
  requireIntentParticipant(game, intent);
  switch (intent.kind) {
    case 'move':
      return playMultiplayerMove(
        game,
        {
          actorId: intent.actorId,
          revision: intent.revision,
          uci: intent.uci,
          setups: intent.setups,
          nowMs: context.nowMs,
        },
        context.rules
      ).game;
    case 'resign':
      return resignGame(game, intent.actorId, context.started);
    case 'withdraw':
      return withdrawFromGame(game, intent.actorId, context.started);
    case 'abort':
      return abortGame(game, context.started);
    case 'claim-win':
    case 'claim-draw':
      return decideClaim(game, intent, context);
    case 'sync':
      return game;
    default:
      return DRAW_DECISIONS[intent.kind](game, intent.actorId);
  }
}

function nullIfAbsent<V>(value: V | null | undefined): V | null {
  return value ?? null;
}

export function multiplayerGameFromRoom(game: MatchRoomGame): MultiplayerGame {
  return {
    ...game,
    winners: nullIfAbsent(game.winners),
    red_id: nullIfAbsent(game.red_id),
    blue_id: nullIfAbsent(game.blue_id),
    time_control: nullIfAbsent(game.time_control),
    white_ms: nullIfAbsent(game.white_ms),
    black_ms: nullIfAbsent(game.black_ms),
    red_ms: nullIfAbsent(game.red_ms),
    blue_ms: nullIfAbsent(game.blue_ms),
    clock_at_ms: nullIfAbsent(game.clock_at_ms),
    draw_offer_by: nullIfAbsent(game.draw_offer_by),
    rematch_offer_by: nullIfAbsent(game.rematch_offer_by),
    rematch_of: nullIfAbsent(game.rematch_of),
    white_rating: nullIfAbsent(game.white_rating),
    black_rating: nullIfAbsent(game.black_rating),
    red_rating: nullIfAbsent(game.red_rating),
    blue_rating: nullIfAbsent(game.blue_rating),
    white_rating_diff: nullIfAbsent(game.white_rating_diff),
    black_rating_diff: nullIfAbsent(game.black_rating_diff),
    red_rating_diff: nullIfAbsent(game.red_rating_diff),
    blue_rating_diff: nullIfAbsent(game.blue_rating_diff),
    draw_votes: nullIfAbsent(game.draw_votes),
    rematch_votes: nullIfAbsent(game.rematch_votes),
    setup_ready: nullIfAbsent(game.setup_ready),
    turn_due_ms: nullIfAbsent(game.turn_due_ms),
    turn_due_revision: nullIfAbsent(game.turn_due_revision),
    stand_ins: nullIfAbsent(game.stand_ins),
    seat_changes: nullIfAbsent(game.seat_changes),
    stakes: nullIfAbsent(game.stakes),
  };
}

export type PgnDeltaMode = 'space' | 'concat' | 'trim-star' | 'replace';

export function encodePgnDelta(
  beforePgn: string,
  afterPgn: string
): {
  readonly pgnDelta: string;
  readonly pgnMode?: Exclude<PgnDeltaMode, 'space'>;
} {
  if (beforePgn === '') return { pgnDelta: afterPgn };
  if (afterPgn.startsWith(`${beforePgn} `))
    return { pgnDelta: afterPgn.slice(beforePgn.length + 1) };
  if (
    beforePgn.endsWith(' *') &&
    afterPgn.startsWith(`${beforePgn.slice(0, -2)} `)
  )
    return {
      pgnDelta: afterPgn.slice(beforePgn.length - 1),
      pgnMode: 'trim-star',
    };
  if (afterPgn.startsWith(beforePgn))
    return { pgnDelta: afterPgn.slice(beforePgn.length), pgnMode: 'concat' };
  return { pgnDelta: afterPgn, pgnMode: 'replace' };
}

export function computePgnDelta(beforePgn: string, afterPgn: string): string {
  return encodePgnDelta(beforePgn, afterPgn).pgnDelta;
}

export function applyPgnDelta(
  beforePgn: string,
  pgnDelta: string,
  pgnMode: PgnDeltaMode = 'space'
): string {
  if (pgnMode === 'replace') return pgnDelta;
  if (pgnMode === 'concat') return `${beforePgn}${pgnDelta}`;
  if (pgnMode === 'trim-star') {
    const base = beforePgn.endsWith(' *') ? beforePgn.slice(0, -2) : beforePgn;
    if (base === '') return pgnDelta;
    return pgnDelta === '' ? base : `${base} ${pgnDelta}`;
  }
  if (beforePgn === '') return pgnDelta;
  return pgnDelta === '' ? beforePgn : `${beforePgn} ${pgnDelta}`;
}

export function isDoAuthoritativeTurnGame(
  game: {
    readonly fen: string;
    readonly setup_ready?: string | null | undefined;
  },
  rules: TurnGames
): boolean {
  if ((game.setup_ready ?? null) !== null) return false;
  const positionRules = rules.forPosition(game.fen);
  if (positionRules.setup !== undefined) return false;
  if (rules.simulation(positionRules.id) !== undefined) return false;
  if (rules.turnsForPosition(game.fen) === undefined) return false;
  return multiplayerHandsRules(game, rules) === undefined;
}
