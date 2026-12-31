import { changeAvailabilities } from '@platform/matchmaking-sql-shared/owner-repository';
import { emitTamperRefusal } from '@platform/room-shared/types';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql, { join } from '@platform/sql-shared/sql';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import { acceptsGameStarts } from '@platform/turn-game-shared/game-capabilities';
import {
  type GamePositionRules,
  gameSides,
  type TurnGames,
} from '@platform/turn-game-shared/game-rules';
import type { RegisteredSimulation } from '@platform/turn-game-shared/game-simulation';
import { telemetrySubjectId } from '@product/infra-observability-shared/domain-event';
import type { MultiplayerGame } from './game-state';
import { matchChoiceOf, matchPresetPosition, stakesOf } from './match-choice';
import { withTurnDue } from './match-turn-limit';
import { scheduleMultiplayerDeadline } from './multiplayer-deadline';
import { dealMultiplayerHands } from './multiplayer-hands';
import { scheduleMultiplayerNotices } from './multiplayer-notices';
import { formatMultiplayerRating } from './multiplayer-rating';
import { multiplayerPeople } from './multiplayer-roster';
import { initialSetupReady } from './multiplayer-setup';
import { publishMatchGame } from './publish-match-game';
import { MultiplayerRatingRepository } from './rating-repository';
import { gameCreatedEvent } from './telemetry';
import { startingMs, timeControlOf } from './time-control';

export type NewMultiplayerGame = {
  readonly id: string;
  readonly whiteId: string;
  readonly blackId: string;
  readonly redId?: string;
  readonly blueId?: string;
  readonly timeControl: string;
  readonly rematchOf: string | null;
  readonly nowMs: number;
  readonly serverNow?: () => Date;
  readonly preloadedRatings?: ReadonlyMap<string, string>;
  readonly createId?: () => string;
  readonly initialPosition?: string;
  readonly stakes?: string | null;
};

export async function readShownRatings(
  tx: SqlTx,
  people: readonly string[],
  timeControl: string
): Promise<ReadonlyMap<string, string>> {
  const control = matchChoiceOf(timeControl);
  if (control === null) return new Map();
  const ratings = await new MultiplayerRatingRepository(tx).readMany(
    people,
    control.ratingPool
  );
  return new Map(
    [...ratings].map(([owner, rating]) => [
      owner,
      formatMultiplayerRating(rating),
    ])
  );
}

async function shownRatings(
  tx: SqlTx,
  input: NewMultiplayerGame
): Promise<ReadonlyMap<string, string>> {
  const people = [
    input.whiteId,
    input.blackId,
    input.redId,
    input.blueId,
  ].filter((person): person is string => Boolean(person));
  return readShownRatings(tx, people, input.timeControl);
}

function startingPosition(
  input: NewMultiplayerGame,
  gameRules: GamePositionRules,
  simulation: RegisteredSimulation | undefined
): string {
  return simulation === undefined
    ? (gameRules.matchedInitial?.() ?? gameRules.initial())
    : simulation.codec.encode(simulation.initialize(input.id));
}

function requireRecognizedPosition(
  position: string,
  gameRules: GamePositionRules,
  simulation: RegisteredSimulation | undefined
): void {
  if (
    !gameRules.recognizes(position) ||
    (simulation !== undefined && simulation.codec.decode(position) === null)
  )
    throw new Error('invalid initial multiplayer position');
}

function clockFields(
  input: NewMultiplayerGame,
  timed: boolean,
  ms: number | null
): Pick<
  MultiplayerGame,
  'white_ms' | 'black_ms' | 'red_ms' | 'blue_ms' | 'clock_at_ms'
> {
  return {
    white_ms: ms,
    black_ms: ms,
    red_ms: input.redId ? ms : null,
    blue_ms: input.blueId ? ms : null,
    clock_at_ms: timed ? input.nowMs : null,
  };
}

function ratingFields(
  input: NewMultiplayerGame,
  ratings: ReadonlyMap<string, string>
): Pick<
  MultiplayerGame,
  'white_rating' | 'black_rating' | 'red_rating' | 'blue_rating'
> {
  return {
    white_rating: ratings.get(input.whiteId) ?? '',
    black_rating: ratings.get(input.blackId) ?? '',
    red_rating: input.redId ? (ratings.get(input.redId) ?? '') : null,
    blue_rating: input.blueId ? (ratings.get(input.blueId) ?? '') : null,
  };
}

function buildInitialMultiplayerGame(
  input: NewMultiplayerGame,
  rules: TurnGames,
  ratings: ReadonlyMap<string, string>
): MultiplayerGame {
  requirePlayers(input, rules);
  const gameRules = rules.forControl(input.timeControl);
  const simulation = rules.simulation(gameRules.id);
  const turns = rules.turnsForPosition(gameRules.initial()) !== undefined;
  const timed = turns && timeControlOf(input.timeControl) !== null;
  const ms = timed ? startingMs(input.timeControl) : null;
  const position =
    input.initialPosition ??
    matchPresetPosition(rules, input.timeControl) ??
    startingPosition(input, gameRules, simulation);
  requireRecognizedPosition(position, gameRules, simulation);
  if (rules.forPosition(position) !== gameRules)
    throw new Error('Wrong initial rules edition');
  const limit = rules.capability(gameRules.id, 'matchmaking')?.turnLimit;
  const game: MultiplayerGame = {
    id: input.id,
    white_id: input.whiteId,
    black_id: input.blackId,
    red_id: input.redId ?? null,
    blue_id: input.blueId ?? null,
    fen: position,
    pgn: '',
    revision: 0,
    turn: turns ? input.whiteId : '',
    outcome: 'ongoing',
    reason: null,
    time_control: input.timeControl,
    ...clockFields(input, timed, ms),
    paused_at_ms: null,
    draw_offer_by: '',
    rematch_offer_by: '',
    draw_votes: null,
    rematch_votes: null,
    rematch_of: input.rematchOf,
    ...ratingFields(input, ratings),
    white_rating_diff: null,
    black_rating_diff: null,
    red_rating_diff: null,
    blue_rating_diff: null,
    setup_ready: initialSetupReady(rules, input.timeControl),
    stakes: stakesOf({ stakes: input.stakes }),
  };
  return limit === undefined ? game : withTurnDue(game, limit, input.nowMs);
}

function requirePlayers(input: NewMultiplayerGame, rules: TurnGames): void {
  const declared = gameSides(rules.forControl(input.timeControl));
  const declaredSides = new Set<string>(declared);
  const supplied = {
    white: input.whiteId,
    black: input.blackId,
    red: input.redId,
    blue: input.blueId,
  };
  const people = declared.map((side) => supplied[side]);
  if (
    people.some((person) => !person) ||
    new Set(people).size !== declared.length ||
    Object.entries(supplied).some(
      ([side, person]) => person && !declaredSides.has(side)
    )
  )
    throw new MutationError(
      'GAME_PLAYER_COUNT',
      'Fill every required place with a different person.'
    );
}

async function insertGame(
  tx: SqlTx,
  game: MultiplayerGame,
  nowMs: number
): Promise<void> {
  const iso = new Date(nowMs).toISOString();
  await tx.run(sql`INSERT INTO chess_multiplayer_games
    (id, match_id, white_id, black_id, fen, pgn, revision, turn, outcome, reason, time_control,
      white_ms, black_ms, clock_at_ms, paused_at_ms, draw_offer_by, rematch_offer_by, rematch_of, white_rating,
      black_rating, white_rating_diff, black_rating_diff, red_id, blue_id, red_ms, blue_ms, red_rating, blue_rating, red_rating_diff, blue_rating_diff, draw_votes, rematch_votes, setup_ready,
      turn_due_ms, turn_due_revision, stakes, created_at, updated_at, deleted_at)
    VALUES (${game.id}, ${game.id}, ${game.white_id}, ${game.black_id}, ${game.fen}, ${game.pgn},
      ${game.revision}, ${game.turn}, ${game.outcome}, ${game.reason}, ${game.time_control},
      ${game.white_ms}, ${game.black_ms}, ${game.clock_at_ms}, ${game.paused_at_ms}, ${game.draw_offer_by},
      ${game.rematch_offer_by}, ${game.rematch_of}, ${game.white_rating}, ${game.black_rating},
      ${null}, ${null}, ${game.red_id}, ${game.blue_id}, ${game.red_ms}, ${game.blue_ms}, ${game.red_rating}, ${game.blue_rating}, ${null}, ${null}, ${null}, ${null}, ${game.setup_ready},
      ${game.turn_due_ms ?? null}, ${game.turn_due_revision ?? null}, ${game.stakes ?? null}, ${iso}, ${iso}, ${null})`);
}

async function claimPlayerSlots(
  tx: SqlTx,
  gameId: string,
  people: readonly string[],
  iso: string
): Promise<void> {
  const result =
    await tx.run(sql`INSERT INTO chess_multiplayer_players (id, owner_id, game_id, created_at, updated_at, deleted_at)
    VALUES ${join(people.map((ownerId) => sql`(${ownerId}, ${ownerId}, ${gameId}, ${iso}, ${iso}, ${null})`))}
    ON CONFLICT (id) DO UPDATE SET game_id = excluded.game_id, updated_at = excluded.updated_at, deleted_at = ${null}
    WHERE chess_multiplayer_players.game_id IS NULL
      OR chess_multiplayer_players.game_id = excluded.game_id
      OR chess_multiplayer_players.deleted_at IS NOT NULL
      OR NOT EXISTS (
        SELECT 1 FROM chess_multiplayer_games AS active_game
        WHERE active_game.id = chess_multiplayer_players.game_id
          AND active_game.outcome = 'ongoing'
          AND active_game.deleted_at IS NULL
          AND (
            (active_game.white_id = chess_multiplayer_players.owner_id AND (',' || COALESCE(active_game.stand_ins, '') || ',') NOT LIKE '%,white,%')
            OR (active_game.black_id = chess_multiplayer_players.owner_id AND (',' || COALESCE(active_game.stand_ins, '') || ',') NOT LIKE '%,black,%')
            OR (active_game.red_id = chess_multiplayer_players.owner_id AND (',' || COALESCE(active_game.stand_ins, '') || ',') NOT LIKE '%,red,%')
            OR (active_game.blue_id = chess_multiplayer_players.owner_id AND (',' || COALESCE(active_game.stand_ins, '') || ',') NOT LIKE '%,blue,%')
          )
      )`);
  if (result.changes !== people.length) {
    emitTamperRefusal({
      code: 'active_player_slot_conflict',
      layer: 'matchmaking',
      reason: 'refused overwriting active multiplayer player slot',
    });
    throw new MutationError(
      'CHESS_PLAYER_BUSY',
      'A player is already in an active multiplayer game.'
    );
  }
}

export async function createMultiplayerGame(
  tx: SqlTx,
  input: NewMultiplayerGame,
  rules: TurnGames
): Promise<void> {
  if (!acceptsGameStarts(rules.forControl(input.timeControl)))
    throw new MutationError(
      'GAME_PAUSED',
      'This game is temporarily unavailable for new matches.'
    );
  const ratings = input.preloadedRatings ?? (await shownRatings(tx, input));
  const game = buildInitialMultiplayerGame(input, rules, ratings);
  const iso = new Date(input.nowMs).toISOString();
  const people = multiplayerPeople(game);
  const writes: Promise<unknown>[] = [
    claimPlayerSlots(tx, game.id, people, iso),
    insertGame(tx, game, input.nowMs),
    dealMultiplayerHands(tx, game, {
      rules,
      createId: input.createId,
      nowMs: input.nowMs,
    }),
    changeAvailabilities(tx, {
      ownerIds: people,
      available: false,
      nowMs: input.nowMs,
    }),
    scheduleMultiplayerDeadline(tx, game, input.nowMs),
    scheduleMultiplayerNotices(
      tx,
      { before: null, after: game },
      input.nowMs,
      input.serverNow
    ),
    announceGame(tx, game, input),
    ...(input.createId === undefined
      ? []
      : [
          publishMatchGame(
            {
              tx,
              env: {
                now: () => new Date(input.nowMs),
                createId: input.createId,
                ...(input.serverNow === undefined
                  ? {}
                  : { serverNow: input.serverNow }),
              },
            },
            game
          ),
        ]),
  ];
  await Promise.allSettled(writes);
  await Promise.all(writes);
}

async function announceGame(
  tx: SqlTx,
  game: MultiplayerGame,
  input: NewMultiplayerGame
): Promise<void> {
  await gameCreatedEvent.outbox.enqueue(
    {
      tx,
      env: {
        now: () => new Date(input.nowMs),
        createId: () => input.id,
      },
    },
    {
      attributes: {
        'game.id': game.id,
        'game.mode': 'multiplayer',
        ...(game.time_control === null
          ? {}
          : { 'game.time_control': game.time_control }),
        'participant.white.id': telemetrySubjectId(
          `subject.id:${game.white_id}`
        ),
        ...(game.red_id
          ? {
              'participant.red.id': telemetrySubjectId(
                `subject.id:${game.red_id}`
              ),
            }
          : {}),
        ...(game.blue_id
          ? {
              'participant.blue.id': telemetrySubjectId(
                `subject.id:${game.blue_id}`
              ),
            }
          : {}),
        'participant.black.id': telemetrySubjectId(
          `subject.id:${game.black_id}`
        ),
      },
      envelope: { id: game.id, occurredAtMs: input.nowMs },
    }
  );
}
