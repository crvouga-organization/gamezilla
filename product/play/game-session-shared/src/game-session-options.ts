import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import type { GameSessionChoice } from './game-session-choice';
import { configureGameSession } from './game-session-configuration';
import { soloGameSession } from './game-session-local';
import {
  DEFAULT_BOT_DIFFICULTY,
  type GameSession,
  type GameSessionSide,
} from './game-session-state';

export function seatBotLevels(
  game: GameSession,
  side: GameSessionSide,
  rules: TurnGames
) {
  if (game.tournamentSeats || game.tournamentId || !game.sides.includes(side))
    return undefined;
  if (
    game[side].kind !== 'bot' &&
    !(
      game.mode === 'vs-human' &&
      game[side].kind === 'open' &&
      game.sides.filter((each) => game[each].kind !== 'bot').length > 2
    )
  )
    return undefined;
  return rules.capability(rules.forPosition(game.fen).id, 'vs-bot')?.bots
    .difficulties;
}

const PERSON_ONLY_OPERATIONS: readonly string[] = [
  'claim',
  'release',
  'invite',
  'accept',
  'decline',
  'revoke',
  'local',
  'open',
  'close',
  'take',
];

function modeRefusal(
  game: GameSession,
  choice: GameSessionChoice
): string | undefined {
  if (
    game.mode === 'vs-human' &&
    game.sides.length === 2 &&
    choice.operation === 'difficulty'
  )
    return 'choose Play Bots to play against a bot';
  if (
    game.mode === 'vs-bot' &&
    PERSON_ONLY_OPERATIONS.includes(choice.operation)
  )
    return 'choose Play Friend to play with another person';
  return undefined;
}

function offersDifficulty(
  game: GameSession,
  choice: Extract<GameSessionChoice, { operation: 'difficulty' }>,
  rules: TurnGames
): boolean {
  const levels = seatBotLevels(game, choice.side, rules);
  if (levels?.length === 0)
    return (
      game[choice.side].kind === 'open' &&
      choice.difficulty === DEFAULT_BOT_DIFFICULTY
    );
  return levels?.includes(choice.difficulty) ?? false;
}

function optionRefusal(
  game: GameSession,
  choice: GameSessionChoice,
  rules: TurnGames,
  gameId: string
): string | undefined {
  if (
    choice.operation === 'difficulty' &&
    !offersDifficulty(game, choice, rules)
  )
    return 'difficulty not offered';
  if (
    choice.operation === 'clock' &&
    rules.turnsForPosition(game.fen) === undefined
  )
    return 'choose the game score instead of a turn clock';
  if (choice.operation === 'local' && game[choice.side].kind === 'person')
    return 'release the seat first';
  if (
    choice.operation === 'local' &&
    rules.capability(gameId, 'vs-human')?.localPlayers !== true
  )
    return 'this game does not offer two players on one device';
  return undefined;
}

function reservedSeatRefusal(
  game: GameSession,
  choice: GameSessionChoice,
  actor: string
) {
  const seats = game.tournamentSeats;
  if (!seats) return undefined;
  if (['swap', 'local', 'close'].includes(choice.operation))
    return 'tournament seats are fixed';
  if (!('side' in choice)) return undefined;
  const assigned = seats[game.sides.indexOf(choice.side)];
  if (choice.operation === 'invite')
    return choice.person === assigned
      ? undefined
      : 'invite the assigned player';
  if (
    ['take', 'accept', 'claim'].includes(choice.operation) &&
    actor !== assigned
  )
    return 'seat reserved for a tournament player';
  return undefined;
}

export function configuredGameSession(
  game: GameSession,
  choice: GameSessionChoice,
  actor: string,
  rules: TurnGames
): { readonly game: GameSession; readonly reason: string } {
  const definition = rules.forPosition(game.fen);
  const refusal =
    reservedSeatRefusal(game, choice, actor) ??
    modeRefusal(game, choice) ??
    optionRefusal(game, choice, rules, definition.id);
  if (refusal !== undefined) return { game, reason: refusal };
  if (choice.operation === 'rules') {
    if (game.tournamentRules)
      return { game, reason: 'tournament rules are fixed' };
    const position = definition.configuration?.apply(
      game.fen,
      choice.choice,
      `${game.id}:${game.revision}`
    );
    return position == null
      ? { game, reason: 'invalid game options; choose an offered value' }
      : {
          game: {
            ...game,
            fen: position,
            ready: [],
            revision: game.revision + 1,
          },
          reason: '',
        };
  }
  const configured = configureGameSession(game, choice, actor);
  if (
    configured.sides.some((side) => configured[side].kind === 'local') &&
    !soloGameSession(configured, rules)
  )
    return {
      game,
      reason:
        'replace the player on this device before inviting another person',
    };
  return { game: configured, reason: '' };
}
