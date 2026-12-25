import { TURN_GAMES } from '@libs/game-scenarios-harness-ts/targets';
import type { TurnHarnessGame } from '@libs/game-session-harness-ts/harness-game';
import { present } from '@pkgs/assert-root-shared-ts/present';
import type { ScenarioTarget } from '@pkgs/deterministic-scenario-shared-ts/target';
import { gameFamily } from '@pkgs/turn-game-shared-ts/game-rules';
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
  'specs/quoridor/quoridor-movement.feature, quoridor-walls.feature, quoridor-objectives.feature and quoridor-modes.feature';

const REFEREES: Readonly<Record<string, Enrol>> = {
  battleship: enrolling(
    'specs/battleship/battleship-shots.feature, battleship-sinking.feature and battleship-fleet-placement.feature; option texts of libs/battleship-client-ts/src/battleship-frame.tsx',
    BATTLESHIP_REFEREE
  ),
  chess: enrolling(
    'specs/chess/game-session-chess-rules.feature, game-session-material.feature and game-session-position-draws.feature; the FIDE laws of chess',
    CHESS_REFEREE
  ),
  'connect-four': enrolling(
    'specs/connect-four/play-connect-four.feature',
    CONNECT_FOUR_REFEREE
  ),
  hearts: enrolling(
    'specs/hearts/hearts-tricks.feature, hearts-breaking.feature, hearts-passing.feature and hearts-scoring.feature; option texts of libs/hearts-client-ts/src/hearts-frame.tsx',
    HEARTS_REFEREE
  ),
  quoridor: (game) =>
    game.shared.turnGame.rules.id === 'quoridor'
      ? enrolling(QUORIDOR_SPECS, TWO_SIDED_QUORIDOR_REFEREE)(game)
      : enrolling(QUORIDOR_SPECS, QUORIDOR_REFEREE)(game),
  'word-tiles': enrolling(
    'specs/word-tiles/word-tiles-turns.feature, word-tiles-racks.feature, word-tiles-scores.feature, word-tiles-words.feature and word-tiles-endings.feature',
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
