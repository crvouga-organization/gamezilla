import type { Message } from '@platform/message-shared/message';
import type { RoomState } from '@platform/room-shared/types';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import type { GameCommandContext } from '@product/spaces-shared/game';
import type { GameSessionChoice } from './game-session-choice';
import {
  ChangeLocalGameSession,
  type GameSessionWake,
  PlayGameSessionBot,
} from './game-session-commands';
import { rematchPosition } from './game-session-configuration';
import {
  creatorAloneInGameSession,
  gameSessionHand,
  gameSessionHandsRules,
} from './game-session-hands';
import { gameSessionBots } from './game-session-position';
import type { GameSession } from './game-session-state';
import {
  GameSessionsAttr,
  gameSessionAwaitingSetup,
  gameSessionTerminal,
} from './game-session-state';

export function soloGameSession(
  game: GameSession | null,
  rules: TurnGames
): boolean {
  return (
    game === null ||
    (rules.forPosition(game.fen).setup === undefined &&
      creatorAloneInGameSession(game))
  );
}

export function localGameSessionChoiceAllowed(
  game: GameSession | null,
  choice: GameSessionChoice,
  rules: TurnGames
): boolean {
  if (choice.operation === 'invite') return false;
  if (
    choice.operation === 'create' &&
    choice.game !== undefined &&
    rules.games.find((each) => each.rules.id === choice.game)?.rules.setup !==
      undefined
  )
    return false;
  return soloGameSession(game, rules);
}

function dealtPosition(
  game: GameSession | null,
  choice: GameSessionChoice,
  rules: TurnGames
): string | null {
  if (game === null) return null;
  if (choice.operation === 'start' && game.status === 'configuring')
    return game.fen;
  return choice.operation === 'rematch' && gameSessionTerminal(game)
    ? rematchPosition(game, rules)
    : null;
}

function withDealDraws(
  state: RoomState,
  payload: Message,
  random: GameCommandContext['random'],
  rules: TurnGames
): Message {
  if (!ChangeLocalGameSession.is(payload)) return payload;
  const { choice } = payload.payload;
  const game = GameSessionsAttr.from(state).current;
  const dealt = dealtPosition(game, choice, rules);
  if (game === null || dealt === null) return payload;
  const hands = gameSessionHandsRules(game, rules);
  if (hands === undefined || payload.payload.draws !== undefined)
    return payload;
  const draws: number[] = [];
  hands.deal(dealt, () => {
    const draw = random();
    draws.push(draw);
    return draw;
  });
  return ChangeLocalGameSession({ ...payload.payload, draws });
}

export function currentWake(
  game: GameSession | null,
  wake: GameSessionWake
): game is GameSession {
  return (
    game !== null &&
    game.status === 'active' &&
    !gameSessionAwaitingSetup(game) &&
    game.id === wake.gameId &&
    game.moves.length === wake.ply &&
    (!game.rewound || wake.revision === game.revision) &&
    (game.awaiting.length > 0
      ? game.awaiting.includes(wake.side)
      : game.turn === wake.side)
  );
}

function botTurn(state: RoomState, payload: Message, rules: TurnGames) {
  if (!PlayGameSessionBot.is(payload) || 'move' in payload.payload) return null;
  const game = GameSessionsAttr.from(state).current;
  const wake = payload.payload;
  const { side } = wake;
  if (!currentWake(game, wake) || game.standIns.includes(side)) return null;
  const hands = gameSessionHandsRules(game, rules);
  const hand = hands === undefined ? null : gameSessionHand(state, game, side);
  if (hands !== undefined && hand === null) return null;
  return {
    wake,
    bots: gameSessionBots(game, rules),
    position: game.fen,
    strength: game.difficulty[side],
    hand,
  };
}

export function startScheduledBot(
  state: RoomState,
  payload: Message,
  turn: {
    at: number;
    random: GameCommandContext['random'];
    complete: (command: Message | null) => void;
  },
  rules: TurnGames
) {
  const bot = botTurn(state, payload, rules);
  if (!bot?.bots.search) return null;
  const { position, strength, hand, wake } = bot;
  return bot.bots.search(
    { position, strength, hand, random: turn.random },
    (move) => {
      turn.complete(
        move === null
          ? null
          : PlayGameSessionBot({ ...wake, at: turn.at, move })
      );
    }
  );
}

export function prepareLocalGameSessionCommand(
  state: RoomState,
  payload: Message,
  turn: { at: number; random: GameCommandContext['random'] },
  rules: TurnGames
): Message {
  const { at, random } = turn;
  if (!PlayGameSessionBot.is(payload) || 'move' in payload.payload)
    return withDealDraws(state, payload, random, rules);
  const bot = botTurn(state, payload, rules);
  if (!bot) return payload;
  const move = bot.bots.choose?.(bot.position, bot.strength, random, bot.hand);
  if (!move) throw new Error('active bot game has no legal move');
  return PlayGameSessionBot({ ...bot.wake, at, move });
}
