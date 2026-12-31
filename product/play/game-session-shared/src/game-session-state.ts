import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import { createAttrNamespace } from '@platform/attribute-shared/attribute';
import {
  assertGameSides,
  type BotDifficulty,
  GAME_SIDES,
  type GameSide,
  requireTwoPlayerSide,
} from '@platform/turn-game-shared/game-rules';
import { GAME_PLATFORM_NAMESPACE } from '@product/game-matchmaking-shared/durable-names';
import { simulationExecutionSchema } from '@product/game-matchmaking-shared/simulation-execution';
import * as z from 'zod';

export const GAME_SESSION_SIDES = GAME_SIDES;
export type GameSessionSide = (typeof GAME_SESSION_SIDES)[number];
export const gameSessionSideSchema = z.enum(GAME_SESSION_SIDES);
const gameSessionParticipantSchema = z
  .object({
    kind: z.enum(['person', 'bot', 'local', 'invitation', 'open', 'closed']),
    person: z.string(),
  })
  .strict()
  .refine(
    (p) =>
      (p.kind === 'person' || p.kind === 'invitation') === p.person.length > 0
  );
export type GameSessionParticipant = z.infer<
  typeof gameSessionParticipantSchema
>;
export const OPEN_GAME_SESSION_SIDE: GameSessionParticipant = {
  kind: 'open',
  person: '',
};
export const BOT_GAME_SESSION_SIDE: GameSessionParticipant = {
  kind: 'bot',
  person: '',
};
export const LOCAL_GAME_SESSION_SIDE: GameSessionParticipant = {
  kind: 'local',
  person: '',
};
export const CLOSED_GAME_SESSION_SIDE: GameSessionParticipant = {
  kind: 'closed',
  person: '',
};

const MOVE_CODE_LIMIT = 256;
type RecordedMove = { uci: string; san: string };
function isRecordedMove(value: unknown): value is RecordedMove {
  if (typeof value !== 'object' || value === null) return false;
  if (!('uci' in value && 'san' in value)) return false;
  const { uci, san } = value;
  return (
    typeof uci === 'string' &&
    uci.length > 0 &&
    uci.length <= MOVE_CODE_LIMIT &&
    typeof san === 'string' &&
    san.length > 0 &&
    Object.keys(value).length === 2
  );
}
export const gameSessionMoveSchema = z.custom<RecordedMove>(isRecordedMove);

function checkedOnce<T extends object>(schema: z.ZodType<T>) {
  const checked = new WeakSet<object>();
  function isChecked(value: unknown): value is T {
    return typeof value === 'object' && value !== null && checked.has(value);
  }
  return z.unknown().transform((value, context): T => {
    if (isChecked(value)) return value;
    const result = schema.safeParse(value);
    if (!result.success) {
      for (const issue of result.error.issues) context.addIssue({ ...issue });
      return z.NEVER;
    }
    checked.add(result.data);
    return result.data;
  });
}

export const PLAY_MODES = ['vs-human', 'vs-bot'] as const;
export type PlayMode = (typeof PLAY_MODES)[number];

export const gameSessionSchema = z
  .object({
    tournamentPairing: z.string().min(1).optional(),
    tournamentSeats: z.array(z.string().min(1)).min(2).max(4).optional(),
    tournamentRules: z.string().min(1).optional(),
    tournamentClock: z.literal(true).optional(),
    tournamentId: z.string().min(1).optional(),
    id: z.string().min(1),
    creator: z.string().min(1),
    mode: z.enum(PLAY_MODES).optional(),
    status: z.enum(['configuring', 'active', 'completed', 'cancelled']),
    white: gameSessionParticipantSchema,
    black: gameSessionParticipantSchema,
    red: gameSessionParticipantSchema.default(CLOSED_GAME_SESSION_SIDE),
    blue: gameSessionParticipantSchema.default(CLOSED_GAME_SESSION_SIDE),
    sides: z
      .array(gameSessionSideSchema)
      .refine(
        (sides) =>
          sides.length >= 2 &&
          sides.every((side, index) => side === GAME_SIDES[index])
      )
      .default(['white', 'black']),
    ready: z.array(gameSessionSideSchema),
    minutes: z.number().int().min(0).max(180),
    increment: z.number().int().min(0).max(60),
    difficulty: z
      .object({
        white: z.enum(['easy', 'medium', 'hard']),
        black: z.enum(['easy', 'medium', 'hard']),
        red: z.enum(['easy', 'medium', 'hard']).default('medium'),
        blue: z.enum(['easy', 'medium', 'hard']).default('medium'),
      })
      .default({
        white: 'medium',
        black: 'medium',
        red: 'medium',
        blue: 'medium',
      }),
    revision: z.number().int().nonnegative(),
    execution: simulationExecutionSchema.optional(),
    startedAt: z.number().int().nonnegative().nullable(),
    endedAt: z.number().int().nonnegative().nullable(),
    turnStartedAt: z.number().int().nonnegative().nullable(),
    remaining: z
      .object({
        white: z.number().nonnegative(),
        black: z.number().nonnegative(),
        red: z.number().nonnegative().default(0),
        blue: z.number().nonnegative().default(0),
      })
      .strict(),
    turn: gameSessionSideSchema,
    fen: z.string().min(1),
    moves: z.array(gameSessionMoveSchema),
    outcome: z.string(),
    outcomeReason: z.string().default(''),
    undoApprovals: z.array(z.string().min(1)).max(4).optional(),
    rewound: z.literal(true).optional(),
    drawAcceptedBy: z.array(z.string()).default([]),
    drawOfferedBy: z.string(),
    declinedOffers: z.array(z.string()).default([]),
    awaiting: z.array(gameSessionSideSchema).default([]),
    committed: z.array(gameSessionSideSchema).default([]),
    setupReady: z.array(gameSessionSideSchema).optional(),
    standIns: z.array(gameSessionSideSchema).default([]),
    hadStandIn: z.boolean().optional(),
  })
  .strict()
  .refine(
    (game) =>
      game.sides.includes(game.turn) &&
      [
        ...game.ready,
        ...game.awaiting,
        ...game.committed,
        ...(game.setupReady ?? []),
      ].every((side) => game.sides.includes(side)) &&
      game.awaiting.every((side) => !game.committed.includes(side)) &&
      game.standIns.every((side) => game[side].kind === 'person')
  )
  .refine((game) =>
    GAME_SESSION_SIDES.every(
      (side) => game.sides.includes(side) || game[side].kind === 'closed'
    )
  )
  .transform((game) => ({
    ...game,
    mode:
      game.mode ??
      (game.sides.some((side) => game[side].kind === 'bot') &&
      game.sides.every(
        (side) =>
          game[side].kind === 'bot' || game[side].person === game.creator
      )
        ? 'vs-bot'
        : 'vs-human'),
  }));
export type GameSession = z.infer<typeof gameSessionSchema>;
const keptGameSessionSchema = checkedOnce(gameSessionSchema);
export const gameSessionsSchema = z
  .object({
    current: keptGameSessionSchema.nullable(),
    history: z.array(keptGameSessionSchema),
  })
  .strict();
export type GameSessions = z.infer<typeof gameSessionsSchema>;
export const EMPTY_GAME_SESSIONS: GameSessions = { current: null, history: [] };

const PARSED = new WeakMap<object, GameSessions>();

function rememberGameSessions(
  value: unknown,
  parsed: GameSessions
): GameSessions {
  if (typeof value === 'object' && value !== null) PARSED.set(value, parsed);
  PARSED.set(parsed, parsed);
  return parsed;
}

export function validateGameSessions(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const checked = gameSessionsSchema.safeParse(value);
  if (!checked.success) return false;
  if (PARSED.get(value) !== value) rememberGameSessions(value, checked.data);
  return true;
}

function parseGameSessions(value: unknown): GameSessions {
  if (value === undefined) return EMPTY_GAME_SESSIONS;
  if (typeof value === 'object' && value !== null) {
    const known = PARSED.get(value);
    if (known !== undefined) return known;
  }
  return rememberGameSessions(value, gameSessionsSchema.parse(value));
}
const ns = createAttrNamespace(GAME_PLATFORM_NAMESPACE, 'custom');
export const GameSessionsAttr = ns.json('games', parseGameSessions);

export const DEFAULT_BOT_DIFFICULTY = 'medium' satisfies BotDifficulty;
export function newGameSession(options: {
  id: string;
  creator: string;
  position: string;
  sides?: readonly GameSide[];
  mode?: PlayMode;
  difficulty?: BotDifficulty | undefined;
}): GameSession {
  const {
    id,
    creator,
    position,
    sides = ['white', 'black'],
    mode = 'vs-human',
    difficulty,
  } = options;
  const initialDifficulty = difficulty ?? DEFAULT_BOT_DIFFICULTY;
  assertGameSides({ id: 'play-game', sides });
  const opponent =
    mode === 'vs-bot' ? BOT_GAME_SESSION_SIDE : OPEN_GAME_SESSION_SIDE;
  return {
    id,
    creator,
    mode,
    status: 'configuring',
    white: { kind: 'person', person: creator },
    black: opponent,
    red: sides.includes('red') ? opponent : CLOSED_GAME_SESSION_SIDE,
    blue: sides.includes('blue') ? opponent : CLOSED_GAME_SESSION_SIDE,
    sides: [...sides],
    ready: [],
    minutes: 0,
    increment: 0,
    difficulty: {
      white: initialDifficulty,
      black: initialDifficulty,
      red: initialDifficulty,
      blue: initialDifficulty,
    },
    revision: 0,
    startedAt: null,
    endedAt: null,
    turnStartedAt: null,
    remaining: { white: 0, black: 0, red: 0, blue: 0 },
    turn: 'white',
    fen: position,
    moves: [],
    outcome: '',
    outcomeReason: '',
    drawAcceptedBy: [],
    drawOfferedBy: '',
    declinedOffers: [],
    awaiting: [],
    committed: [],
    standIns: [],
    hadStandIn: false,
  };
}

export function otherGameSessionSide(side: GameSessionSide): GameSessionSide {
  return requireTwoPlayerSide(side) === 'white' ? 'black' : 'white';
}

export function gameSessionPersonSide(
  game: GameSession,
  person: string
): GameSessionSide | null {
  return (
    game.sides.find(
      (side) => game[side].kind === 'person' && game[side].person === person
    ) ?? null
  );
}

export function gameSessionSeatedPeople(game: GameSession): string[] {
  const people = game.sides.flatMap((side) =>
    game[side].kind === 'person' ? [game[side].person] : []
  );
  return [...new Set(people)].sort();
}

export function gameSessionSharesBoard(game: GameSession): boolean {
  return (
    game.execution === undefined &&
    game.sides.some((seat) => game[seat].kind === 'local')
  );
}

export function gameSessionPlayingSide(
  game: GameSession,
  person: string
): GameSessionSide | null {
  const side = gameSessionPersonSide(game, person);
  if (
    side !== null &&
    game.status === 'active' &&
    game.execution === undefined &&
    game[game.turn].kind === 'local' &&
    game.creator === person &&
    !game.standIns.includes(side)
  )
    return game.turn;
  return side;
}

export function gameSessionActiveParticipant(
  games: GameSessions,
  person: string
): boolean {
  const game = games.current;
  return (
    game !== null &&
    game.status === 'active' &&
    gameSessionPersonSide(game, person) !== null
  );
}

export const VS_HUMAN_SCREEN = 'vs-human';
export const VS_BOT_SCREEN = 'vs-bot';

export function gameSessionUnderWay(games: GameSessions): boolean {
  return games.current?.status === 'active';
}

export function gameSessionTerminal(game: GameSession): boolean {
  return game.status === 'completed' || game.status === 'cancelled';
}

export function gameSessionStartable(game: GameSession): boolean {
  return (
    game.status === 'configuring' &&
    (!game.sides.some((side) => game[side].kind === 'local') ||
      gameSessionPersonSide(game, game.creator) !== null) &&
    game.sides.every(
      (side) =>
        game[side].kind === 'bot' ||
        game[side].kind === 'local' ||
        (game[side].kind === 'person' && game.ready.includes(side))
    )
  );
}

export function gameSessionBotPlays(
  game: GameSession,
  side: GameSessionSide
): boolean {
  return game[side].kind === 'bot' || game.standIns.includes(side);
}

export function gameSessionCommitting(game: GameSession): boolean {
  return game.status === 'active' && game.awaiting.length > 0;
}

export function gameSessionSetupReadySides(game: {
  readonly setupReady?: readonly GameSessionSide[] | undefined;
}): readonly GameSessionSide[] {
  return game.setupReady ?? [];
}

export function gameSessionAwaitingSetup(game: {
  readonly status: GameSession['status'];
  readonly setupReady?: readonly GameSessionSide[] | undefined;
  readonly sides: readonly GameSessionSide[];
}): boolean {
  return (
    game.status === 'active' &&
    game.setupReady !== undefined &&
    game.setupReady.length < game.sides.length
  );
}

export function gameSessionTimeLeft(
  game: GameSession,
  side: GameSessionSide,
  now: number
): number {
  const elapsed =
    game.status === 'active' &&
    !gameSessionCommitting(game) &&
    !gameSessionAwaitingSetup(game) &&
    game.turn === side &&
    game.turnStartedAt !== null
      ? Math.max(0, now - game.turnStartedAt)
      : 0;
  return Math.max(0, game.remaining[side] - elapsed);
}

export function gameSessionRemaining(
  game: GameSession,
  now: number
): GameSession['remaining'] {
  return {
    white: gameSessionTimeLeft(game, 'white', now),
    black: gameSessionTimeLeft(game, 'black', now),
    red: gameSessionTimeLeft(game, 'red', now),
    blue: gameSessionTimeLeft(game, 'blue', now),
  };
}

export function rotatedGameSessionSide(
  game: GameSession,
  side: GameSessionSide
): GameSessionSide {
  assert.positiveInteger(
    game.sides.length,
    'game session must have at least one side'
  );
  return present(
    game.sides[
      (game.sides.indexOf(side) + game.sides.length - 1) % game.sides.length
    ],
    'game.sides[ (game.sides.indexOf(side) + game.sides.length - 1) % game.sides.leng'
  );
}
