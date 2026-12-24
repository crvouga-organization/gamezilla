import { present } from '@platform/assert-shared/present';
import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import { gameFamily } from '@platform/turn-game-shared/game-rules';
import { TURN_GAMES } from '@product/game-scenarios-harness/targets';
import type { TurnHarnessGame } from '@product/game-session-harness/harness-game';
import { BATTLESHIP_REFEREE } from './battleship-referee';
import { CHESS_REFEREE } from './chess-referee';
import { CONNECT_FOUR_REFEREE } from './connect-four-referee';
import { HEARTS_REFEREE } from './hearts-referee';
import { matchedTarget } from './matched-target';
import {
  QUORIDOR_REFEREE,
  TWO_SIDED_QUORIDOR_REFEREE,
} from './quoridor-referee';
import type { Referee } from './referee';
import type { RefereedGame } from './referee-target';
import { refereeTarget } from './referee-target';
import { WORD_TILES_REFEREE } from './word-tiles-referee';

type Enrolled = {
  readonly rules: ScenarioTarget;
  readonly matched: readonly ScenarioTarget[];
};
type Enrol = (game: TurnHarnessGame) => Enrolled;

export function refereed<M>(
  { shared: { turnGame }, label }: TurnHarnessGame,
  specs: string,
  referee: Referee<M>
): RefereedGame<M> {
  const { rules } = turnGame;
  return {
    id: rules.id,
    subject: gameFamily(rules),
    name: label,
    specs,
    rules,
    referee,
  };
}

function enrolling<M>(specs: string, referee: Referee<M>): Enrol {
  return (game) => {
    const own = refereed(game, specs, referee);
    const { turnGame } = game.shared;
    return {
      rules: refereeTarget(own),
      matched:
        turnGame.capabilities.matchmaking === undefined
          ? []
          : [matchedTarget(own, turnGame)],
    };
  };
}

const QUORIDOR_SPECS =
  'product/games/quoridor/specs/quoridor-movement.feature, quoridor-walls.feature, quoridor-objectives.feature and quoridor-modes.feature';

const REFEREES: Readonly<Record<string, Enrol>> = {
  battleship: enrolling(
    'product/games/battleship/specs/battleship-shots.feature, battleship-sinking.feature and battleship-fleet-placement.feature; option texts of product/games/battleship/battleship-client/src/battleship-frame.tsx',
    BATTLESHIP_REFEREE
  ),
  chess: enrolling(
    'product/games/chess/specs/game-session-chess-rules.feature, game-session-material.feature and game-session-position-draws.feature; the FIDE laws of chess',
    CHESS_REFEREE
  ),
  'connect-four': enrolling(
    'product/games/connect-four/specs/play-connect-four.feature',
    CONNECT_FOUR_REFEREE
  ),
  hearts: enrolling(
    'product/games/hearts/specs/hearts-tricks.feature, hearts-breaking.feature, hearts-passing.feature and hearts-scoring.feature; option texts of product/games/hearts/hearts-client/src/hearts-frame.tsx',
    HEARTS_REFEREE
  ),
  quoridor: (game) =>
    game.shared.turnGame.rules.id === 'quoridor'
      ? enrolling(QUORIDOR_SPECS, TWO_SIDED_QUORIDOR_REFEREE)(game)
      : enrolling(QUORIDOR_SPECS, QUORIDOR_REFEREE)(game),
  'word-tiles': enrolling(
    'product/games/word-tiles/specs/word-tiles-turns.feature, word-tiles-racks.feature, word-tiles-scores.feature, word-tiles-words.feature and word-tiles-endings.feature',
    WORD_TILES_REFEREE
  ),
};

const ENROLLED: readonly Enrolled[] = TURN_GAMES.map((game) => {
  const family = gameFamily(game.shared.turnGame.rules);
  return present(
    REFEREES[family],
    `an independent referee for ${game.shared.id}: write one for the rules family "${family}" and list it in targets.ts`
  )(game);
});

export const RULES_TARGETS: readonly ScenarioTarget[] = ENROLLED.map(
  ({ rules }) => rules
);

export const MATCHED_TARGETS: readonly ScenarioTarget[] = ENROLLED.flatMap(
  ({ matched }) => matched
);

export const TURN_GAME_TARGETS: readonly ScenarioTarget[] = [
  ...RULES_TARGETS,
  ...MATCHED_TARGETS,
];
