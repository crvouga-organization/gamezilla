import { present } from '@platform/assert-shared/present';
import type { BotSearch } from './game-companion';
import type { PuzzleFeedCapability } from './game-puzzle-feed';
import type { GameRecordMetadata } from './game-record';
import type { RegisteredSimulation } from './game-simulation';
import type { MatchPreset } from './match-preset';
import { assertMatchedTurns } from './matched-turns';

export { type GameRecordMetadata, gameClockTime } from './game-record';

export const GAME_SIDES = ['white', 'black', 'red', 'blue'] as const;
export type GameSide = (typeof GAME_SIDES)[number];
export const TWO_PLAYER_SIDES = ['white', 'black'] as const;
export type TwoPlayerSide = (typeof TWO_PLAYER_SIDES)[number];

export function requireTwoPlayerSide(side: GameSide): TwoPlayerSide {
  if (side !== 'white' && side !== 'black')
    throw new Error(`The two-seat game does not include ${side}`);
  return side;
}
export type BotDifficulty = 'easy' | 'medium' | 'hard';
export const BOT_DIFFICULTIES = ['easy', 'medium', 'hard'] as const;
export type GameWinner = GameSide | 'draw' | readonly GameSide[];
export type PlayedPosition = {
  readonly position: string;
  readonly history: string;
  readonly turn: GameSide;
  readonly label: string;
  readonly winner: GameWinner | null;
  readonly reason: string | null;
};

export function plainWinner(
  winner: GameWinner,
  sides: readonly GameSide[]
): GameWinner {
  if (typeof winner === 'string') return winner;
  const winners = sides.filter((side) => winner.includes(side));
  if (
    winners.length === 0 ||
    winners.length !== winner.length ||
    new Set(winner).size !== winner.length
  )
    throw new Error('A result names only seats of the game, at least one');
  if (winners.length === sides.length) return 'draw';
  return winners.length === 1 ? present(winners[0], 'winners[0]') : winners;
}

export function winningSides(
  winner: GameWinner,
  sides: readonly GameSide[]
): readonly GameSide[] {
  const plain = plainWinner(winner, sides);
  if (plain === 'draw') return sides;
  return typeof plain === 'string' ? [plain] : plain;
}
export type RecordedMove = {
  readonly action?: string;
  readonly side?: GameSide;
  readonly label: string;
  readonly before: string;
  readonly after: string;
};
export type GameSetups = Readonly<
  Record<'white' | 'black', string> & Partial<Record<'red' | 'blue', string>>
>;
export type ResolveSetupOptions =
  | 'reveal-on-victory'
  | {
      readonly review?: 'reveal-on-victory';
      readonly random?: () => number;
    };

export type PrivateSetupRules = {
  readonly rejection?: (fen: string, proposal: string) => string | undefined;
  readonly canPropose?: (position: string, proposal: string) => boolean;
  readonly accept: (setup: string, position?: string) => string | null;
  readonly random: (random: () => number, position?: string) => string;
  readonly resolve: (
    position: string,
    proposal: string,
    setups: GameSetups,
    review?: ResolveSetupOptions
  ) => string | null;
};
export type HandsResolution =
  | {
      readonly action: string;
      readonly hidden: string;
    }
  | {
      readonly refusal: string;
    };
export type DealtHandsRules = {
  readonly deal: (position: string, random: () => number) => string;
  readonly hand: (hidden: string, side: GameSide) => string;
  readonly resolve: (
    position: string,
    proposal: string,
    hidden: string
  ) => HandsResolution;
  readonly proposals: (position: string, hand: string) => readonly string[];
  readonly commit?: PrivateCommitRules;
};
export type CommitmentAcceptance =
  | { readonly commitment: string }
  | { readonly refusal: string };
export type GameCommitments = Readonly<Partial<Record<GameSide, string>>>;
type PrivateCommitRules = {
  readonly sides: (position: string) => readonly GameSide[];
  readonly accept: (
    position: string,
    side: GameSide,
    hand: string,
    commitment: string
  ) => CommitmentAcceptance;
  readonly resolve: (
    position: string,
    commitments: GameCommitments,
    hidden: string
  ) => { readonly action: string; readonly hidden: string };
};

export function pendingCommitments(
  rules: Pick<GameRules, 'hands'>,
  position: string,
  committed: readonly GameSide[]
): readonly GameSide[] {
  return (rules.hands?.commit?.sides(position) ?? []).filter(
    (side) => !committed.includes(side)
  );
}
export type GamePositionRules = {
  readonly matchedInitial?: () => string;
  readonly turnRejection?: (turn: GameSide, player: GameSide | null) => string;
  readonly id: string;
  readonly family?: string;
  readonly sides?: readonly GameSide[];
  readonly cooperative?: (position: string) => boolean;
  readonly recognizes: (position: string) => boolean;
  readonly initial: () => string;
  readonly setup?: PrivateSetupRules;
  readonly configuration?: {
    /** A choice that draws something at random draws it from `seed`, so everyone who applies the choice with the same seed gets the same position. */
    readonly apply: (
      position: string,
      choice: string,
      seed?: string
    ) => string | null;
    readonly restart: (position: string) => string;
  };
};

export type GameRules = GamePositionRules & {
  readonly hands?: DealtHandsRules;
  readonly prepare?: () => Promise<void>;
  readonly turnOrder?:
    | 'rotation'
    | 'rules'
    | ((position: string) => 'rotation' | 'rules');
  readonly play: (
    position: string,
    action: string,
    history: string,
    actions: readonly string[]
  ) => PlayedPosition | null;
  readonly replay: (
    actions: readonly string[],
    ply: number,
    retained?: string
  ) => string;
  readonly legal: (position: string) => readonly string[];
  readonly canWin: (position: string, side: GameSide) => boolean;
  readonly moves: (
    position: string,
    history: string,
    actions: readonly string[]
  ) => readonly RecordedMove[];
};
export function gameFamily(rules: Pick<GameRules, 'id' | 'family'>): string {
  const family = rules.family ?? rules.id;
  if (!/^[a-z][a-z0-9-]{0,31}$/.test(family))
    throw new Error(`${rules.id}: game family must be a lowercase slug`);
  return family;
}

export function gameSides(
  rules: Pick<GameRules, 'sides'>
): readonly GameSide[] {
  return rules.sides ?? TWO_PLAYER_SIDES;
}

export function assertGameSides(rules: Pick<GameRules, 'id' | 'sides'>): void {
  const sides = gameSides(rules);
  if (
    sides.length < 2 ||
    sides.length > GAME_SIDES.length ||
    sides.some((side, index) => side !== GAME_SIDES[index])
  )
    throw new Error(
      `${rules.id}: declare two to four ordered seats: white, black, then red and blue`
    );
}

export type GameNoticeText = {
  readonly timeoutDraw?: (flagged: GameSide) => string;
  readonly side: (side: GameSide) => string;
  readonly ending: (reason: string) => string | undefined;
};
export type GameBotChoices = {
  readonly search?: BotSearch;
  readonly difficulties: readonly BotDifficulty[];
  readonly delayMs?: number | undefined;
  readonly choose?: (
    position: string,
    difficulty: BotDifficulty,
    random: () => number,
    hand: string | null
  ) => string | null;
};
export type GameBots = GameBotChoices & {
  readonly choose: NonNullable<GameBotChoices['choose']>;
};
type HumanPlayCapability = {
  readonly localPlayers?: true;
};
export type MatchTurnLimit = {
  readonly seconds: number;
  readonly winners: (
    position: string,
    stayed: readonly GameSide[]
  ) => readonly GameSide[];
};
export type MatchmakingCapability = {
  readonly namespace: string;
  readonly notice: GameNoticeText;
} & (
  | { readonly clockChoices?: never; readonly turnLimit?: MatchTurnLimit }
  | {
      readonly clockChoices: true;
      readonly turnLimit?: never;
      readonly customIncrement?: true;
      readonly presets?: readonly MatchPreset[];
      readonly notice: GameNoticeText & {
        readonly timeoutDraw: (flagged: GameSide) => string;
      };
    }
);
export type HistoryCapability = {
  readonly positionKey?: (position: string) => string | undefined;
  readonly record: (
    position: string,
    history: string,
    metadata: GameRecordMetadata
  ) => string;
};
export type TurnGameCapabilities = {
  readonly 'vs-human'?: HumanPlayCapability;
  readonly 'vs-bot'?: { readonly bots: GameBotChoices };
  readonly puzzles?: PuzzleFeedCapability;
} & (
  | {
      readonly matchmaking: MatchmakingCapability;
      readonly history: HistoryCapability;
    }
  | {
      readonly matchmaking?: never;
      readonly history?: HistoryCapability;
    }
);
export type GameCapability = keyof TurnGameCapabilities;
export const GAME_CAPABILITIES = [
  'vs-human',
  'vs-bot',
  'matchmaking',
  'history',
  'puzzles',
] as const satisfies readonly GameCapability[];
const CAPABILITY_REQUIRES: Readonly<
  Partial<Record<GameCapability, readonly GameCapability[]>>
> = { matchmaking: ['history'] };
export type RegisteredGame = {
  readonly rules: GamePositionRules;
  readonly simulation?: RegisteredSimulation;
  readonly capabilities: TurnGameCapabilities;
  readonly unprefixedNamespace?: true;
};
export type RegisteredTurnGame = RegisteredGame & { readonly rules: GameRules };

export function isTurnRules(rules: GamePositionRules): rules is GameRules {
  return ['play', 'replay', 'legal', 'canWin', 'moves'].every(
    (key) => key in rules && typeof Reflect.get(rules, key) === 'function'
  );
}
export function offeredCapabilities(
  game: RegisteredGame
): readonly GameCapability[] {
  return GAME_CAPABILITIES.filter(
    (capability) => game.capabilities[capability] !== undefined
  );
}
export type TurnGames = {
  readonly games: readonly RegisteredGame[];
  readonly forPosition: (position: string) => GamePositionRules;
  readonly byId: (id: string) => GamePositionRules;
  readonly turnsForPosition: (position: string) => GameRules | undefined;
  readonly simulation: (id: string) => RegisteredSimulation | undefined;
  readonly forControl: (control: string) => GamePositionRules;
  readonly offers: (id: string, capability: GameCapability) => boolean;
  readonly capability: <C extends GameCapability>(
    id: string,
    capability: C
  ) => TurnGameCapabilities[C] | undefined;
};

export { rulesChooseTurn } from './matched-turns';

function assertPrivateState(game: RegisteredGame): void {
  const turns = isTurnRules(game.rules) ? game.rules : undefined;
  if (
    gameSides(game.rules).length > 2 &&
    (game.rules.setup !== undefined || game.capabilities.puzzles !== undefined)
  )
    throw new Error(
      `${game.rules.id}: private setups and puzzles require two declared seats`
    );
  if (turns?.hands !== undefined && game.rules.setup !== undefined)
    throw new Error(
      `${game.rules.id}: a game deals hands or has private setups, not both`
    );
  if (turns?.hands !== undefined && game.capabilities.puzzles !== undefined)
    throw new Error(
      `${game.rules.id}: a rated puzzle shows its whole position to the solver, so a game with dealt hands offers no puzzle feed — offer authored puzzle content instead`
    );
}

function assertRules(game: RegisteredGame): void {
  if (game.capabilities.puzzles !== undefined && !isTurnRules(game.rules))
    throw new Error(`${game.rules.id}: puzzles require turn rules`);
  if (!isTurnRules(game.rules) && game.simulation === undefined)
    throw new Error(
      `${game.rules.id}: supply turn rules or a simulation capability`
    );
  if (
    isTurnRules(game.rules) &&
    game.simulation !== undefined &&
    game.simulation.commands === undefined
  )
    throw new Error(
      `${game.rules.id}: combining turn rules and simulation requires command rebasing`
    );
}

function assertSetupPuzzles(game: RegisteredGame): void {
  if (game.rules.setup !== undefined && game.capabilities.puzzles !== undefined)
    throw new Error(
      `${game.rules.id}: a puzzle shows its whole position to the solver, so a game with private setups offers no puzzles — remove capabilities.puzzles`
    );
}

function assertCapabilityRequirements(game: RegisteredGame): void {
  for (const capability of GAME_CAPABILITIES)
    for (const need of CAPABILITY_REQUIRES[capability] ?? [])
      if (
        game.capabilities[capability] !== undefined &&
        game.capabilities[need] === undefined
      )
        throw new Error(
          `${game.rules.id}: offering ${capability} needs ${need} too (every finished matched game offers its game record) — add capabilities.${need}`
        );
}

function assertTurnLimit(game: RegisteredGame): void {
  const limit = game.capabilities.matchmaking?.turnLimit;
  if (limit === undefined) return;
  if (!Number.isSafeInteger(limit.seconds) || limit.seconds <= 0)
    throw new Error(
      `${game.rules.id}: a matched turn limit is a positive whole number of seconds`
    );
  if (!isTurnRules(game.rules) || game.rules.setup !== undefined)
    throw new Error(
      `${game.rules.id}: a matched turn limit needs turn rules without private setups`
    );
  if (game.capabilities['vs-bot']?.bots.choose === undefined)
    throw new Error(
      `${game.rules.id}: a matched turn limit hands an absent seat to a computer player — add capabilities['vs-bot'] with bots.choose`
    );
}

function assertRequirements(game: RegisteredGame): void {
  assertTurnLimit(game);
  if (game.capabilities.matchmaking !== undefined && isTurnRules(game.rules))
    assertMatchedTurns(game.rules);
  assertPrivateState(game);
  assertRules(game);
  assertSetupPuzzles(game);
  assertCapabilityRequirements(game);
}

const NAMESPACES = [
  {
    of: 'matchmaking',
    read: (game: RegisteredGame) => game.capabilities.matchmaking?.namespace,
  },
  {
    of: 'puzzle',
    read: (game: RegisteredGame) => game.capabilities.puzzles?.namespace,
  },
] as const;

function assertNamespace(
  game: RegisteredGame,
  kind: string,
  namespace: string
) {
  const id = game.rules.id;
  if (namespace === '' && game.unprefixedNamespace !== true)
    throw new Error(
      `${id}: the unprefixed ${kind} namespace "" belongs to the platform's durable game alone — use "${id}/"`
    );
  if (namespace !== '' && namespace !== `${id}/`)
    throw new Error(`${id}: ${kind} namespace "${namespace}" is not "${id}/"`);
}

const CATALOGUE_SOURCE_KEY = /^[a-z0-9-]{1,40}$/;

function assertCatalogueSources(games: readonly RegisteredGame[]): void {
  const keys = new Set<string>();
  for (const game of games) {
    const source = game.capabilities.puzzles?.source;
    if (source === undefined) continue;
    if (!CATALOGUE_SOURCE_KEY.test(source.key))
      throw new Error(
        `${game.rules.id}: puzzle source key "${source.key}" must be 1–40 of a–z, 0–9 and -`
      );
    if (keys.has(source.key))
      throw new Error(
        `${game.rules.id}: puzzle source key "${source.key}" is taken`
      );
    keys.add(source.key);
  }
}

function assertDistinct(games: readonly RegisteredGame[]): void {
  if (new Set(games.map((g) => g.rules.id)).size !== games.length)
    throw new Error('Duplicate game rules');
  for (const game of games) {
    gameFamily(game.rules);
    assertGameSides(game.rules);
    assertRequirements(game);
  }
  for (const { of, read } of NAMESPACES) {
    const namespaces = new Set<string>();
    for (const game of games) {
      const namespace = read(game);
      if (namespace === undefined) continue;
      assertNamespace(game, of, namespace);
      if (namespaces.has(namespace))
        throw new Error(
          `${game.rules.id}: ${of} namespace "${namespace}" is taken`
        );
      namespaces.add(namespace);
    }
  }
  assertCatalogueSources(games);
  for (const game of games) {
    const initial = game.rules.initial();
    const claimed = games.filter((other) => other.rules.recognizes(initial));
    if (claimed.length !== 1 || claimed[0] !== game)
      throw new Error(
        `${game.rules.id}: its starting position must be recognized by it alone`
      );
  }
}
export function createTurnGames(games: readonly RegisteredGame[]): TurnGames {
  assertDistinct(games);
  const one = (matches: readonly GamePositionRules[]): GamePositionRules => {
    if (matches.length !== 1)
      throw new Error('Unknown or ambiguous game rules');
    return present(matches[0], 'matches[0]');
  };
  const registered = (id: string) => games.find((game) => game.rules.id === id);
  return {
    games,
    turnsForPosition: (position) => {
      const rules = one(
        games
          .filter((game) => game.rules.recognizes(position))
          .map((game) => game.rules)
      );
      return isTurnRules(rules) ? rules : undefined;
    },
    simulation: (id) => registered(id)?.simulation,
    offers: (id, capability) =>
      registered(id)?.capabilities[capability] !== undefined,
    capability: (id, capability) => registered(id)?.capabilities[capability],
    byId: (id) =>
      one(games.filter((g) => g.rules.id === id).map((g) => g.rules)),
    forPosition: (position) =>
      one(
        games.filter((g) => g.rules.recognizes(position)).map((g) => g.rules)
      ),
    forControl: (control) => {
      const namespace = control.includes('/')
        ? `${control.split('/')[0]}/`
        : '';
      return one(
        games
          .filter((g) => g.capabilities.matchmaking?.namespace === namespace)
          .map((g) => g.rules)
      );
    },
  };
}
export async function prepareTurnGames(turnGames: TurnGames): Promise<void> {
  await Promise.all(
    turnGames.games.map((game) =>
      turnGames.turnsForPosition(game.rules.initial())?.prepare?.()
    )
  );
}

export function requireTurnGames(env: {
  readonly turnGames?: TurnGames;
}): TurnGames {
  if (env.turnGames === undefined)
    throw new Error('The composition root must inject turn-game rules');
  return env.turnGames;
}
