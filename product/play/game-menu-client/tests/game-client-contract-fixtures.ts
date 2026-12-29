import {
  boardOnly,
  fixedPlayers,
  standardSeats,
  standingsFromWinner,
} from '@platform/turn-game-shared/game-frame';
import type { PuzzleFeedCapability } from '@platform/turn-game-shared/game-puzzle-feed';
import type { PuzzlePacks } from '@platform/turn-game-shared/game-puzzle-packs';
import type {
  GameRules,
  GameSide,
  GameWinner,
} from '@platform/turn-game-shared/game-rules';
import type { GameClient } from '@product/game-menu-client/game-client';
import { defineGameClient } from '@product/game-menu-client/game-client';
import type { PuzzleFeedClient } from '@product/game-puzzle-client/puzzle-feed-client';
import { defineGame } from '@product/game-session-shared/game-definition';

export const rules: GameRules = {
  id: 'race',
  recognizes: (position) => /^race:\d+$/.test(position),
  initial: () => 'race:0',
  play(position, action) {
    const count = Number(position.slice('race:'.length));
    if (action !== 'step' || count >= 7) return null;
    const next = count + 1;
    return {
      position: `race:${String(next)}`,
      history: '',
      turn: next % 2 === 0 ? 'white' : 'black',
      label: String(next),
      winner: next === 7 ? (next % 2 === 1 ? 'white' : 'black') : null,
      reason: next === 7 ? 'finish line' : null,
    };
  },
  replay: () => 'race:0',
  legal: (position) => (position === 'race:7' ? [] : ['step']),
  canWin: () => true,
  moves: () => [],
};
export const turnAutomation = {
  choose: () => 'step',
  perform: async () => {},
};
export const history = { record: (position: string) => position };
export const puzzles: PuzzleFeedCapability = {
  namespace: 'race/',
  content: { validate: () => ({ ok: true }) },
  marks: (_position, action) => ({ from: null, to: action }),
  isCell: (cell) => cell.length > 0,
};
export const plain = defineGame({
  rules,
  capabilities: { history },
  turnAutomation,
});
export const withPuzzles = defineGame({
  rules,
  capabilities: { history, puzzles },
  turnAutomation,
});
export const puzzleFeedPart: PuzzleFeedClient = { Board: () => null };
export const contentFrame = { stats: {}, turnStatus: () => null };

export const frame = {
  drawOffers: true,
  players: fixedPlayers(2),
  options: [],
  seats: standardSeats(),
  createBoard: boardOnly(() => null),
  turnStatus: () => null,
  result: (_position: string, winner: GameWinner | null) => ({
    scoreLabel: null,
    standings: standingsFromWinner(winner, ['white', 'black']),
  }),
} as const;

export const parts = {
  title: 'Race',
  caption: 'Count to seven first',
  subtitle: () => 'Take turns counting on.',
  presentation: {
    canFlip: false,
    cues: () => [],
    name: () => 'Race',
    Board: () => null,
    sideLabel: (side: GameSide) => (side === 'white' ? 'Hare' : 'Tortoise'),
    frame,
    endingDescription: () => undefined,
    timeoutDrawDescription: () => 'Drawn on time.',
    endingLabel: () => 'finish line',
  },
};
export const client: GameClient = { ...parts, shared: plain };

export const content: PuzzlePacks = {
  rulesVersion: 1,
  rules: {
    validateDefinition: () => ({ valid: true }),
    initial: () => ({ accepted: true, state: rules.initial() }),
    validateState: (_definition, state) =>
      rules.recognizes(state) ? { valid: true } : { valid: false, issues: [] },
    apply: (_definition, state, action) => {
      const change = rules.play(state, action, '', []);
      return change === null
        ? { accepted: false, issues: [] }
        : { accepted: true, state: change.position };
    },
    complete: (_definition, state) => state === 'race:7',
  },
};

export const defineUntypedClient = (input: object) =>
  Reflect.apply(defineGameClient, undefined, [input]);
