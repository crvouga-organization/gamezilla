import { defineGame } from '@product/game-session-shared/game-definition';
import type { GameRules } from '@platform/turn-game-shared/game-rules';

const FINISH = 4;
const STEP = 'advance-token';

const rules: GameRules = {
  id: 'counting-race',
  recognizes: (position) => /^race:[0-4]$/.test(position),
  initial: () => 'race:0',
  play: (position, action) => {
    const count = Number(position.slice('race:'.length));
    if (action !== STEP || count >= FINISH) return null;
    const finished = count + 1 === FINISH;
    return {
      position: `race:${String(count + 1)}`,
      history: String(count + 1),
      turn: count % 2 === 0 ? 'black' : 'white',
      label: `step ${String(count + 1)}`,
      winner: finished ? 'black' : null,
      reason: finished ? 'finish line' : null,
    };
  },
  replay: (_actions, ply) => `race:${String(ply)}`,
  legal: (position) => (position === `race:${String(FINISH)}` ? [] : [STEP]),
  canWin: () => true,
  moves: () => [],
};

export const SPACE_GAME = rules.id;
export const SPACE_GAME_STEP = STEP;

export const spaceGame = defineGame({
  rules,
  capabilities: { 'vs-human': { localPlayers: true } },
  turnAutomation: { choose: () => STEP, perform: async () => {} },
});
