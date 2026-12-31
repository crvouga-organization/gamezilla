import { present } from '@platform/assert-shared/present';
import { isTurnRules } from '@platform/turn-game-shared/game-capabilities';
import type {
  GamePositionRules,
  GameRules,
  TurnGames,
} from '@platform/turn-game-shared/game-rules';
import {
  createTurnGames,
  gameSides,
  prepareTurnGames,
} from '@platform/turn-game-shared/game-rules';
import { APP } from '@product/app-shell-shared/app-subs';
import {
  matchChoiceOf,
  offeredMatchChoices,
} from '@product/game-matchmaking-shared/match-choice';
import type { MultiplayerRatingPool } from '@product/game-matchmaking-shared/time-control';

export type Clock =
  | { readonly kind: 'none' }
  | {
      readonly kind: 'minutes';
      readonly startMs: number;
      readonly gainMs: number;
    }
  | { readonly kind: 'days'; readonly startMs: number };

export type Choice = {
  readonly id: string;
  readonly game: string;
  readonly seats: number;
  readonly clock: Clock;
  readonly pool: MultiplayerRatingPool;
  readonly play: 'open' | 'setup' | 'hands' | 'live';
  readonly turnMs: number | null;
};

const SECOND_MS = 1_000;
const MINUTE_MS = 60 * SECOND_MS;
const GRACE_MS = SECOND_MS;
const DAY_MS = 24 * 60 * MINUTE_MS;

function clockIn(choice: string): Clock {
  const name = choice.split('/').at(-1) ?? choice;
  const minutes = /^(\d+)\+(\d+)$/.exec(name);
  if (minutes !== null)
    return {
      kind: 'minutes',
      startMs: Number(minutes[1]) * MINUTE_MS,
      gainMs: Number(minutes[2]) * SECOND_MS,
    };
  const days = /^(\d+)d$/.exec(name);
  return days === null
    ? { kind: 'none' }
    : { kind: 'days', startMs: Number(days[1]) * DAY_MS };
}

function playOf(games: TurnGames, rules: GamePositionRules): Choice['play'] {
  if (games.simulation(rules.id) !== undefined) return 'live';
  if (rules.setup !== undefined) return 'setup';
  return isTurnRules(rules) && rules.hands !== undefined ? 'hands' : 'open';
}

await prepareTurnGames(APP.turnGames);

export const CHOICES: readonly Choice[] = offeredMatchChoices(
  APP.turnGames
).map(({ id }) => {
  const rules = APP.turnGames.forControl(id);
  const limit = APP.turnGames.capability(rules.id, 'matchmaking')?.turnLimit;
  return {
    id,
    game: rules.id,
    seats: gameSides(rules).length,
    clock: clockIn(id),
    pool: present(matchChoiceOf(id), `the choice ${id}`).ratingPool,
    play: playOf(APP.turnGames, rules),
    turnMs: limit === undefined ? null : limit.seconds * SECOND_MS + GRACE_MS,
  };
});

export function choiceNamed(id: string | null): Choice {
  return present(
    CHOICES.find((choice) => choice.id === id),
    `the offered choice ${String(id)}`
  );
}

export function isOffered(id: string): boolean {
  return CHOICES.some((choice) => choice.id === id);
}

export function turnRulesOf(games: TurnGames, position: string): GameRules {
  return present(
    games.turnsForPosition(position),
    `turn rules for the position ${position}`
  );
}

export const WINNING_LINES: Readonly<
  Record<string, readonly (readonly string[])[]>
> = {
  chess: [
    ['f2f3', 'e7e5', 'g2g4', 'd8h4'],
    ['e2e4', 'e7e5', 'f1c4', 'b8c6', 'd1h5', 'g8f6', 'h5f7'],
  ],
  'connect-four': [
    ['0', '1', '0', '1', '0', '1', '0'],
    ['0', '1', '0', '1', '6', '1', '6', '1'],
  ],
  quoridor: ['e2 e8 e3 e7 e4 e6 e5 e4 e6 e3 e7 e2 e8 e1'.split(' ')],
  'quoridor-hill': ['e2 b5 e8 h5 e3 c5 e7 g5 e4 d5 e6 f5 e5'.split(' ')],
};

export type Opening = {
  readonly line: number;
  readonly played: number;
  readonly from: string | null;
};

export const USUAL_OPENING: Opening = { line: 0, played: 0, from: null };

const FAR_POSITIONS: Readonly<Record<string, readonly string[]>> = {
  chess: ['8/8/8/3k4/8/8/4Q3/4K3 w - - 0 1', '4k3/4q3/8/8/3K4/8/8/8 w - - 0 1'],
  hearts: [
    'hearts:9:play:90,60,60,60:0::0,0,1,25:np.rot',
    'hearts:5:play:40,80,40,80:0::26,0,26,26:np.rot',
  ],
};

export function farPositions(game: string): readonly string[] {
  return FAR_POSITIONS[game] ?? [];
}

function advanced(
  rules: GameRules,
  line: readonly string[],
  plies: number
): string {
  return line.slice(0, plies).reduce(
    (at, action) => {
      const next = rules.play(at.position, action, at.history, []);
      return present(next, `${rules.id} allows ${action} in ${at.position}`);
    },
    { position: rules.initial(), history: '' }
  ).position;
}

function positionAt(rules: GameRules, opening: Opening): string {
  if (opening.from !== null) return opening.from;
  const line = WINNING_LINES[rules.id]?.[opening.line] ?? [];
  return advanced(rules, line, opening.played);
}

const OPENED = new Map<string, TurnGames>();

export function gamesOpenedAt(
  openings: Readonly<Record<string, Opening>>
): TurnGames {
  const key = JSON.stringify(openings);
  const known = OPENED.get(key);
  if (known !== undefined) return known;
  const games = createTurnGames(
    APP.turnGames.games.map((game) => {
      const { rules } = game;
      const opening = openings[rules.id];
      if (opening === undefined || !isTurnRules(rules)) return game;
      if (opening.from === null && opening.played === 0) return game;
      const position = positionAt(rules, opening);
      return { ...game, rules: { ...rules, matchedInitial: () => position } };
    })
  );
  OPENED.set(key, games);
  return games;
}
