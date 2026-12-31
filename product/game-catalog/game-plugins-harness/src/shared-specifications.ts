import {
  GAME_CAPABILITIES,
  offeredCapabilities,
} from '@platform/turn-game-shared/game-capabilities';
import { puzzleLineLayout } from '@platform/turn-game-shared/game-puzzle-feed';
import {
  type GameCapability,
  gameSides,
} from '@platform/turn-game-shared/game-rules';
import {
  type HarnessGame,
  isTurnHarnessGame,
} from '@product/game-session-harness/harness-game';
import { loadSpecificationNeeds } from './load-specification-needs';

const GAME_TRAITS = {
  'two seats': (game: HarnessGame) =>
    gameSides(game.shared.registration.rules).length === 2,
  'more than two seats': (game: HarnessGame) =>
    gameSides(game.shared.registration.rules).length > 2,
  'four seats': (game: HarnessGame) =>
    gameSides(game.shared.registration.rules).length === 4,
  'rotating turns': (game: HarnessGame) =>
    isTurnHarnessGame(game) &&
    game.shared.turnGame.rules.turnOrder !== 'rules' &&
    game.shared.turnGame.rules.hands?.commit === undefined,
  'secret choices': (game: HarnessGame) =>
    isTurnHarnessGame(game) &&
    game.shared.turnGame.rules.hands?.commit !== undefined,
  'a shared victory': (game: HarnessGame) =>
    isTurnHarnessGame(game) && game.fixtures.sharedVictories !== undefined,
  'clock choices': (game: HarnessGame) =>
    game.shared.capabilities.matchmaking?.clockChoices === true,
  'no clock choices': (game: HarnessGame) =>
    game.shared.capabilities.matchmaking !== undefined &&
    game.shared.capabilities.matchmaking.clockChoices === undefined,
  turns: (game: HarnessGame) => game.shared.turnGame !== undefined,
  'no turns': (game: HarnessGame) => game.shared.turnGame === undefined,
  simulation: (game: HarnessGame) =>
    game.shared.registration.simulation !== undefined,
  'a puzzle opponent': (game: HarnessGame) => {
    const puzzles = game.shared.registration.capabilities.puzzles;
    return puzzles !== undefined && puzzleLineLayout(puzzles).solverStep === 2;
  },
  'a side that cannot win': (game: HarnessGame) =>
    isTurnHarnessGame(game) && game.fixtures.secondSideCannotWin !== undefined,
  "a draw by the game's own rules": (game: HarnessGame) =>
    isTurnHarnessGame(game) && game.fixtures.drawByRules !== undefined,
  'a public final position': (game: HarnessGame) =>
    isTurnHarnessGame(game) && game.fixtures.publicFinalPosition === true,
  'a private setup': (game: HarnessGame) =>
    game.shared.registration.rules.setup !== undefined,
  'played on one device': (game: HarnessGame) =>
    isTurnHarnessGame(game) && game.shared.turnGame.rules.setup === undefined,
  'a bot choosing among legal moves': (game: HarnessGame) =>
    isTurnHarnessGame(game) && game.shared.turnGame.rules.hands === undefined,
  'dealt hands': (game: HarnessGame) =>
    isTurnHarnessGame(game) && game.shared.turnGame.rules.hands !== undefined,
  'a seven-move victory': (game: HarnessGame) =>
    isTurnHarnessGame(game) && game.fixtures.firstSideVictory.length === 7,
  'a puzzle file': (game: HarnessGame) =>
    game.shared.registration.capabilities.puzzles?.source !== undefined,
  'a known puzzle won another way': (game: HarnessGame) =>
    isTurnHarnessGame(game) &&
    game.fixtures.puzzles?.some(
      (fixture) => fixture.wonAnotherWay !== undefined
    ) === true,
} as const satisfies Readonly<Record<string, (game: HarnessGame) => boolean>>;
type GameTrait = keyof typeof GAME_TRAITS;

export type ConformanceNeed = GameCapability | GameTrait;

function isTrait(need: string): need is GameTrait {
  return Object.hasOwn(GAME_TRAITS, need);
}

export function capabilitiesOf(
  needs: readonly ConformanceNeed[]
): readonly GameCapability[] {
  return needs.filter((need): need is GameCapability => !isTrait(need));
}

function isNeedName(value: string): value is ConformanceNeed {
  const capabilityNames: readonly string[] = GAME_CAPABILITIES;
  return capabilityNames.includes(value) || Object.hasOwn(GAME_TRAITS, value);
}

export const SHARED_SPECIFICATIONS: Readonly<
  Record<string, readonly ConformanceNeed[]>
> = await loadSpecificationNeeds(isNeedName);

export const SHARED_SPECIFICATION_KINDS = [
  '.feature',
  '.dmn',
  '.openslo.yaml',
] as const;

export function sharedSpecificationStem(specUri: string): string {
  const file = specUri.replace(/^.*\//, '');
  const kind = SHARED_SPECIFICATION_KINDS.find((ending) =>
    file.endsWith(ending)
  );
  if (kind === undefined)
    throw new Error(`${specUri}: not a specification a game is held to`);
  return file.slice(0, -kind.length);
}

export function sharedSpecificationNeeds(
  specUri: string
): readonly ConformanceNeed[] {
  const needs = SHARED_SPECIFICATIONS[sharedSpecificationStem(specUri)];
  if (needs === undefined)
    throw new Error(
      `${specUri}: list the capabilities it shows in SHARED_SPECIFICATIONS (@product/game-plugins-harness/game-conformance)`
    );
  return needs;
}

export function offersAll(
  game: HarnessGame,
  needs: readonly (ConformanceNeed | 'rules')[]
): boolean {
  const offered = offeredCapabilities(game.shared.registration);
  return needs.every((need) =>
    need === 'rules'
      ? true
      : isTrait(need)
        ? GAME_TRAITS[need](game)
        : offered.includes(need)
  );
}

export function specificationGames<Game extends HarnessGame>(
  specUri: string,
  games: readonly Game[]
): readonly Game[] {
  const needs = sharedSpecificationNeeds(specUri);
  return games.filter((game) => offersAll(game, needs));
}

export function requiredGames(
  specUris: readonly string[],
  games: readonly HarnessGame[]
): {
  readonly variants: readonly string[];
  readonly required: Readonly<Record<string, readonly string[]>>;
} {
  return {
    variants: games.map((game) => game.shared.id),
    required: Object.fromEntries(
      specUris.map((uri) => [
        uri,
        specificationGames(uri, games).map((game) => game.shared.id),
      ])
    ),
  };
}

const GAME_CAPABILITY_NAMES: readonly string[] = GAME_CAPABILITIES;

export function isNeed(need: string): need is ConformanceNeed {
  return GAME_CAPABILITY_NAMES.includes(need) || isTrait(need);
}

export function specificationTableProblems(
  table: Readonly<Record<string, readonly string[]>>,
  specUris: readonly string[]
): readonly string[] {
  const out: string[] = [];
  const stems = new Set(specUris.map(sharedSpecificationStem));
  for (const uri of specUris)
    if (table[sharedSpecificationStem(uri)] === undefined)
      out.push(
        `${uri}: list the capabilities it shows in SHARED_SPECIFICATIONS (@product/game-plugins-harness/game-conformance)`
      );
  const traits = Object.keys(GAME_TRAITS).join(', ');
  for (const [stem, needs] of Object.entries(table)) {
    const entry = `SHARED_SPECIFICATIONS["${stem}"]`;
    if (!stems.has(stem))
      out.push(
        `${entry} names no specification in product/play/specs — remove it, or restore the specification`
      );
    if (needs.length === 0)
      out.push(`${entry} lists nothing — list the capabilities it shows`);
    for (const need of needs)
      if (!isNeed(need))
        out.push(
          `${entry} lists "${need}", which is neither a capability (${GAME_CAPABILITIES.join(', ')}) nor a trait (${traits})`
        );
    if (needs.length > 0 && capabilitiesOf(needs.filter(isNeed)).length === 0)
      out.push(
        `${entry} lists no capability — a specification counts toward the capabilities it shows`
      );
  }
  return out;
}
