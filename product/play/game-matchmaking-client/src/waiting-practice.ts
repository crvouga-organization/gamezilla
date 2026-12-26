import { present } from '@platform/assert-shared/present';
import {
  type GameBots,
  type GameRules,
  type GameSide,
  type GameWinner,
  gameSides,
  type TurnGames,
  winningSides,
} from '@platform/turn-game-shared/game-rules';

export type WaitingPractice = {
  readonly position: string;
  readonly history: string;
  readonly hidden: string | null;
  readonly turn: GameSide;
  readonly lastAction: string | null;
  readonly winner: GameWinner | null;
};

export const PRACTICE_SIDE: GameSide = 'white';

type Practiced = { readonly rules: GameRules; readonly bots: GameBots };

function practiced(games: TurnGames, control: string): Practiced | null {
  const base = games.forControl(control);
  const rules = games.turnsForPosition(base.initial());
  const bots = games.capability(base.id, 'vs-bot')?.bots;
  return rules === undefined ||
    rules.setup !== undefined ||
    games.simulation(base.id) !== undefined ||
    bots?.choose === undefined
    ? null
    : { rules, bots: { ...bots, choose: bots.choose } };
}

export function canPractice(games: TurnGames, control: string): boolean {
  return practiced(games, control) !== null;
}

export function startPractice(
  games: TurnGames,
  control: string,
  random: () => number
): WaitingPractice {
  const { rules } = present(practiced(games, control), 'a game to practice');
  const position = rules.matchedInitial?.() ?? rules.initial();
  return {
    position,
    history: '',
    hidden: rules.hands?.deal(position, random) ?? null,
    turn: PRACTICE_SIDE,
    lastAction: null,
    winner: null,
  };
}

export function practiceHand(
  games: TurnGames,
  practice: WaitingPractice,
  side: GameSide = PRACTICE_SIDE
): string | null {
  const hands = games.turnsForPosition(practice.position)?.hands;
  return hands === undefined || practice.hidden === null
    ? null
    : hands.hand(practice.hidden, side);
}

export function playPractice(
  games: TurnGames,
  practice: WaitingPractice,
  proposal: string
): WaitingPractice | null {
  if (practice.winner !== null) return null;
  const rules = present(
    games.turnsForPosition(practice.position),
    'the turn rules of a practice game'
  );
  const resolved =
    rules.hands === undefined || practice.hidden === null
      ? { action: proposal, hidden: practice.hidden }
      : rules.hands.resolve(practice.position, proposal, practice.hidden);
  if ('refusal' in resolved) return null;
  const played = rules.play(
    practice.position,
    resolved.action,
    practice.history,
    []
  );
  return played === null
    ? null
    : {
        position: played.position,
        history: played.history,
        hidden: resolved.hidden,
        turn: played.turn,
        lastAction: resolved.action,
        winner: played.winner,
      };
}

function practiceBot(games: TurnGames, practice: WaitingPractice) {
  return present(
    games.capability(games.forPosition(practice.position).id, 'vs-bot')?.bots,
    'the computer player of a practice game'
  );
}

export function searchPractice(
  games: TurnGames,
  practice: WaitingPractice,
  random: () => number,
  done: (action: string | null) => void
) {
  const bots = practiceBot(games, practice);
  return (
    bots.search?.(
      {
        position: practice.position,
        strength: bots.difficulties[0] ?? 'easy',
        hand: practiceHand(games, practice, practice.turn),
        random,
      },
      done
    ) ?? null
  );
}

export function answerPractice(
  games: TurnGames,
  practice: WaitingPractice,
  random: () => number
): WaitingPractice {
  const bots = practiceBot(games, practice);
  const action = present(
    bots.choose?.(
      practice.position,
      bots.difficulties[0] ?? 'easy',
      random,
      practiceHand(games, practice, practice.turn)
    ),
    'the computer player finds a play while the game goes on'
  );
  return present(
    playPractice(games, practice, action),
    'the rules accept what the computer player chose'
  );
}

export type PracticeStanding = 'mine' | 'theirs' | 'won' | 'lost' | 'drawn';

export function practiceStanding(
  games: TurnGames,
  practice: WaitingPractice
): PracticeStanding {
  if (practice.winner === null)
    return practice.turn === PRACTICE_SIDE ? 'mine' : 'theirs';
  const winners = winningSides(
    practice.winner,
    gameSides(games.forPosition(practice.position))
  );
  if (!winners.includes(PRACTICE_SIDE)) return 'lost';
  return winners.length === 1 ? 'won' : 'drawn';
}
