import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import type { GameCommandContext } from '@libs/spaces-shared-ts/game';
import { GamesRoomAttr } from '@libs/spaces-shared-ts/games';
import {
  spaceMembersRestricted,
  spaceSeatMemberIds,
} from '@libs/spaces-shared-ts/space-members-messages';
import { ROOM_SCHEDULER_IDENTITY } from '@pkgs/room-root-shared-ts/builtin';
import type { HandleResult, RoomState } from '@pkgs/room-root-shared-ts/types';
import {
  gameSides,
  type TurnGames,
} from '@pkgs/turn-game-shared-ts/game-rules';
import { withArenaResignation } from './arena-resignation';
import { gameSessionAwaySince } from './game-session-absence';
import { GameSessionAvailableAttr } from './game-session-availability';
import type { GameSessionChoice } from './game-session-choice';
import type {
  GameSessionBotWake,
  GameSessionWake,
} from './game-session-commands';
import {
  commitGameSessionSide,
  commitmentChoice,
} from './game-session-commit-play';
import { rematchGameSession } from './game-session-configuration';
import { gameSessionCreatorCan } from './game-session-creator-permission';
import {
  dealtHandsChoice,
  decideGameSessionMove,
} from './game-session-hand-play';
import {
  gameSessionHand,
  gameSessionHandsRules,
  gameSessionHidden,
} from './game-session-hands';
import { soloGameSession } from './game-session-local';
import { configuredGameSession } from './game-session-options';
import {
  expireGameSession,
  playGameSessionChoice,
  playGameSessionMove,
} from './game-session-play';
import { gameSessionBotMove, gameSessionBots } from './game-session-position';
import { privateSetupChoice } from './game-session-private-play';
import { gameSessionRefusal } from './game-session-refusal';
import { changedGameSessions, refuseGameSession } from './game-session-result';
import type { GameSession, GameSessions } from './game-session-state';
import {
  GameSessionsAttr,
  gameSessionBotPlays,
  gameSessionPersonSide,
  gameSessionTerminal,
  newGameSession,
} from './game-session-state';
import { isTakebackVote } from './game-session-takeback';
import {
  type Tournament,
  type TournamentRequest,
  tournamentForPairing,
  tournamentPosition,
  tournamentStart,
} from './space-tournament';

function gameForChoice(state: RoomState, choice: GameSessionChoice): string {
  const explicit = choice.operation === 'create' ? choice.game : undefined;
  return explicit ?? GamesRoomAttr.selected.from(state) ?? '';
}

function initialSessionPosition(
  rules: TurnGames,
  id: string,
  commandId: string
): string {
  const simulation = rules.simulation(id);
  return simulation === undefined
    ? rules.byId(id).initial()
    : simulation.codec.encode(simulation.initialize(commandId));
}

function createdGameSession(
  state: RoomState,
  ctx: GameCommandContext,
  choice: GameSessionChoice,
  context: {
    readonly game: GameSession | null;
    readonly members: readonly string[];
    readonly rules: TurnGames;
  }
): GameSession | null {
  const { game, members, rules } = context;
  if (choice.operation === 'rematch' && game !== null) {
    const rematchId = rules.forPosition(game.fen).id;
    return rules.offers(rematchId, game.mode)
      ? rematchGameSession(
          game,
          { id: ctx.commandId, creator: ctx.identity },
          members,
          rules
        )
      : null;
  }
  const id = gameForChoice(state, choice);
  const mode =
    choice.operation === 'create' ? (choice.mode ?? 'vs-human') : game?.mode;
  if (mode === undefined || !rules.offers(id, mode)) return null;
  return newGameSession({
    id: ctx.commandId,
    creator: ctx.identity,
    position: initialSessionPosition(rules, id, ctx.commandId),
    sides: gameSides(rules.byId(id)),
    mode,
    difficulty: choice.operation === 'create' ? choice.difficulty : undefined,
  });
}

function choiceAdmissionRefusal(
  state: RoomState,
  ctx: GameCommandContext,
  admission: {
    readonly members: readonly string[];
    readonly game: GameSession | null;
    readonly rules: TurnGames;
  }
): HandleResult | null {
  const { members, game, rules } = admission;
  if (!members.includes(ctx.identity))
    return refuseGameSession('not in the space');
  if (
    !GameSessionAvailableAttr.from(state) &&
    (game === null || !soloGameSession(game, rules))
  )
    return refuseGameSession('the Game Session is temporarily unavailable');
  return null;
}

function createChoiceResult(
  state: RoomState,
  ctx: GameCommandContext,
  choice: GameSessionChoice,
  context: {
    readonly games: GameSessions;
    readonly game: GameSession | null;
    readonly members: readonly string[];
    readonly rules: TurnGames;
  }
): HandleResult {
  const { games, game, members, rules } = context;
  const created = createdGameSession(state, ctx, choice, {
    game,
    members,
    rules,
  });
  if (created === null)
    return refuseGameSession('the game offers no Game Sessions');
  return changedGameSessions(
    {
      current: created,
      history: game === null ? games.history : [...games.history, game],
    },
    ctx,
    rules
  );
}

function fillTournamentSeats(created: GameSession, players: string[]) {
  for (const [index, side] of created.sides.entries()) {
    const person = players[index];
    if (person)
      created[side] = {
        kind: person === created.creator ? 'person' : 'invitation',
        person,
      };
  }
}
function previousGameChanged(
  previous: GameSession | null,
  expected: string | null
) {
  return (
    (previous?.id ?? null) !== expected ||
    Boolean(previous && !gameSessionTerminal(previous))
  );
}

function applyTournamentSettings(
  created: GameSession,
  event: Tournament,
  rules: TurnGames
) {
  if (event.options) {
    const fen = tournamentPosition(
      rules.byId(event.game),
      created.fen,
      event.options
    );
    if (!fen) return false;
    created.fen = fen;
    created.tournamentRules = event.id;
  }
  if (event.clock)
    Object.assign(created, event.clock, { tournamentClock: true });
  return true;
}

export function prepareTournamentGame(
  state: RoomState,
  ctx: GameCommandContext,
  choice: Extract<TournamentRequest, { operation: 'pair' }>,
  rules: TurnGames
): HandleResult {
  const event = tournamentForPairing(state, ctx, rules, choice);
  if (!event) return refuseGameSession('pairing unavailable');
  const games = GameSessionsAttr.from(state);
  const previous = games.current;
  const why = choiceAdmissionRefusal(state, ctx, {
    members: spaceSeatMemberIds(state),
    game: previous,
    rules,
  });
  if (why) return why;
  if (previousGameChanged(previous, choice.previous))
    return refuseGameSession('game changed');
  const created = createdGameSession(
    state,
    ctx,
    {
      operation: 'create',
      game: event.game,
      mode: 'vs-human',
      gameId: choice.previous,
      revision: previous?.revision ?? 0,
    },
    { game: previous, members: spaceSeatMemberIds(state), rules }
  );
  if (!created || created.sides.length !== choice.players.length)
    return refuseGameSession('game unavailable');
  if (!applyTournamentSettings(created, event, rules))
    return refuseGameSession('tournament options unavailable');
  created.tournamentPairing = event.id;
  created.tournamentSeats = [...choice.players];
  fillTournamentSeats(created, choice.players);
  return changedGameSessions(
    {
      current: created,
      history: previous ? [...games.history, previous] : games.history,
    },
    ctx,
    rules
  );
}

function startedGame(
  state: RoomState,
  game: GameSession,
  rules: TurnGames,
  now: number
) {
  const started = tournamentStart(state, game, rules, now);
  if (game.tournamentPairing && started.tournamentId !== game.tournamentPairing)
    return null;
  return started;
}

function playChoiceResult(
  state: RoomState,
  ctx: GameCommandContext,
  choice: GameSessionChoice,
  context: {
    readonly games: GameSessions;
    readonly game: GameSession | null;
    readonly rules: TurnGames;
  }
): HandleResult {
  const { games, rules } = context;
  if (!context.game) return refuseGameSession('no Game Session');
  const game =
    choice.operation === 'start'
      ? startedGame(state, context.game, rules, ctx.ts)
      : context.game;
  if (!game)
    return refuseGameSession(
      'check the tournament pairing and competitive settings'
    );
  const decision = { state, ctx, game, rules };
  const privately =
    privateSetupChoice(decision, choice) ??
    commitmentChoice(decision, choice) ??
    dealtHandsChoice(decision, choice);
  if (privately !== null) return privately;
  const configured = configuredGameSession(game, choice, ctx.identity, rules);
  if (configured.reason !== '') return refuseGameSession(configured.reason);
  const next = playGameSessionChoice(
    configured.game,
    choice,
    { actor: ctx.identity, now: ctx.ts },
    rules
  );
  if (next === null)
    return refuseGameSession(
      isTakebackVote(choice) ? 'takeback unavailable' : 'move is illegal'
    );
  const result = changedGameSessions({ ...games, current: next }, ctx, rules);
  return withArenaResignation(decision, choice.operation, next, result);
}

export function handleGameSessionChoice(
  state: RoomState,
  ctx: GameCommandContext,
  choice: GameSessionChoice,
  rules: TurnGames
): HandleResult {
  const games = GameSessionsAttr.from(state);
  const members = spaceSeatMemberIds(state);
  const game = games.current;
  const refusal = choiceAdmissionRefusal(state, ctx, {
    members,
    game,
    rules,
  });
  if (refusal !== null) return refusal;
  const expired = game === null ? null : expireGameSession(game, ctx.ts, rules);
  if (expired !== game)
    return changedGameSessions({ ...games, current: expired }, ctx, rules, {
      reason: 'finished',
    });
  const reason = gameSessionRefusal(game, choice, ctx.identity, {
    state,
    members,
    restricted: (a, b) => spaceMembersRestricted(state, a, b),
    awaySince: (person) => gameSessionAwaySince(state, person),
    now: ctx.ts,
  });
  if (game !== null && reason === 'only the participant to move may play') {
    const explain = rules.turnsForPosition(game.fen)?.turnRejection;
    if (explain)
      return refuseGameSession(
        explain(game.turn, gameSessionPersonSide(game, ctx.identity))
      );
  }
  if (reason !== '') return refuseGameSession(reason);
  if (choice.operation === 'create' || choice.operation === 'rematch')
    return createChoiceResult(state, ctx, choice, {
      games,
      game,
      members,
      rules,
    });
  return playChoiceResult(state, ctx, choice, { games, game, rules });
}

function currentWake(
  game: GameSession | null,
  wake: GameSessionWake
): game is GameSession {
  return (
    game !== null &&
    game.status === 'active' &&
    game.id === wake.gameId &&
    game.moves.length === wake.ply &&
    (!game.rewound || wake.revision === game.revision) &&
    (game.awaiting.length > 0
      ? game.awaiting.includes(wake.side)
      : game.turn === wake.side)
  );
}

function choosesRoomBotMove(
  game: GameSession | null,
  ctx: GameCommandContext,
  wake: GameSessionBotWake | GameSessionWake,
  rules: TurnGames
): boolean {
  if (ctx.identity === ROOM_SCHEDULER_IDENTITY || !('move' in wake))
    return false;
  if (game === null) return false;
  if (game.standIns.includes(wake.side)) return true;
  return (
    gameSessionHandsRules(game, rules) !== undefined &&
    !soloGameSession(game, rules)
  );
}

function lacksHiddenState(
  state: RoomState,
  ctx: GameCommandContext,
  game: GameSession,
  rules: TurnGames
): boolean {
  return (
    !ctx.authority &&
    gameSessionHandsRules(game, rules) !== undefined &&
    gameSessionHidden(state, game) === null
  );
}

function botCommitment(
  state: RoomState,
  ctx: GameCommandContext,
  game: GameSession,
  rules: TurnGames
): (side: GameSession['turn']) => HandleResult {
  return (side) => {
    const commitment =
      gameSessionBots(game, rules).choose?.(
        game.fen,
        game.difficulty[side],
        ctx.random,
        gameSessionHand(state, game, side)
      ) ?? null;
    if (commitment === null)
      throw new Error('a committing bot has no commitment');
    return commitGameSessionSide({ state, ctx, game, rules }, side, commitment);
  };
}

type BotWakeDecision = {
  readonly state: RoomState;
  readonly ctx: GameCommandContext;
  readonly game: GameSession;
  readonly rules: TurnGames;
};

function playBotWake(
  decision: BotWakeDecision,
  wake: GameSessionBotWake | GameSessionWake,
  at: number
): HandleResult {
  const { state, ctx, game, rules } = decision;
  if (lacksHiddenState(state, ctx, game, rules))
    return { ok: true, events: [] };
  if (game.awaiting.length > 0)
    return 'move' in wake
      ? commitGameSessionSide({ state, ctx, game, rules }, wake.side, wake.move)
      : botCommitment(state, ctx, game, rules)(wake.side);
  const move =
    'move' in wake
      ? wake.move
      : gameSessionBotMove(game, rules, {
          random: ctx.random,
          hand: gameSessionHand(state, game, game.turn),
        });
  if (move === null) throw new Error('active bot game has no legal move');
  const decided = decideGameSessionMove(state, game, move, rules);
  if ('refusal' in decided) return refuseGameSession(decided.refusal);
  const next = playGameSessionMove(game, decided.action, at, rules);
  if (next === null) return refuseGameSession('move is illegal');
  return changedGameSessions(
    { ...GameSessionsAttr.from(state), current: next },
    ctx,
    rules,
    {
      privately: decided.privately,
    }
  );
}

type WakeAction = GameSessionBotWake | (GameSessionWake & { at: number });

function wakeUnauthorized(
  ctx: GameCommandContext,
  action: { readonly wake: WakeAction; readonly bot: boolean },
  game: GameSession | null,
  rules: TurnGames
): boolean {
  if (ctx.identity === ROOM_SCHEDULER_IDENTITY) return false;
  return !(
    gameSessionCreatorCan(game, ctx.identity, PERMISSION.gameSessionRunLocal) &&
    'at' in action.wake &&
    (action.bot || soloGameSession(game, rules))
  );
}

function playWakeAt(decision: {
  readonly state: RoomState;
  readonly ctx: GameCommandContext;
  readonly games: GameSessions;
  readonly game: GameSession;
  readonly wake: WakeAction;
  readonly bot: boolean;
  readonly rules: TurnGames;
}): HandleResult {
  const { state, ctx, games, game, wake, bot, rules } = decision;
  const at = 'at' in wake ? Math.min(ctx.ts, wake.at) : ctx.ts;
  if (game.turnStartedAt !== null && at < game.turnStartedAt)
    return refuseGameSession('choices changed');
  const expired = expireGameSession(game, at, rules);
  if (expired !== game)
    return changedGameSessions({ ...games, current: expired }, ctx, rules);
  if (!bot || !gameSessionBotPlays(game, wake.side))
    return changedGameSessions(games, ctx, rules);
  return playBotWake({ state, ctx, game, rules }, wake, at);
}

export function handleGameSessionWake(
  state: RoomState,
  ctx: GameCommandContext,
  action: {
    wake: WakeAction;
    bot: boolean;
  },
  rules: TurnGames
): HandleResult {
  const { wake, bot } = action;
  const games = GameSessionsAttr.from(state);
  const game = games.current;
  if (
    wakeUnauthorized(ctx, { wake, bot }, game, rules) ||
    choosesRoomBotMove(game, ctx, wake, rules)
  )
    return refuseGameSession('only the game may move a bot or end a clock');
  if (!GameSessionAvailableAttr.from(state) && !soloGameSession(game, rules))
    return changedGameSessions(games, ctx, rules);
  if (!currentWake(game, wake)) return changedGameSessions(games, ctx, rules);
  return playWakeAt({ state, ctx, games, game, wake, bot, rules });
}
