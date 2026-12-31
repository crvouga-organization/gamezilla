import { present } from '@platform/assert-shared/present';
import { type ConnectFour, playStep } from './connect-four';
import { maxMovesPerRound } from './connect-four-config';
import type { ConnectFourStep } from './connect-four-steps';
import { legalSteps } from './connect-four-variants';

const MAX_STEPS = 256;

type Node = {
  readonly game: ConnectFour;
  readonly replies: { step: ConnectFourStep; child: Node }[];
  turnScore: number;
};

export type EndgameChoice = ConnectFourStep & {
  readonly forced: 'win' | 'draw' | 'loss';
  readonly score: number;
};

function buildTree(game: ConnectFour): Node[] | null {
  const root: Node = { game, replies: [], turnScore: 0 };
  const nodes = [root];
  for (let index = 0; index <= MAX_STEPS; index++) {
    const node = nodes[index];
    if (!node) break;
    if (node.game.result !== 0) continue;
    const steps = legalSteps(node.game);
    if (!steps.length || nodes.length + steps.length > MAX_STEPS + 1)
      return null;
    for (const step of steps) {
      const next = present(playStep(node.game, step), 'legal endgame move');
      if (next.round !== game.round) return null;
      const child: Node = { game: next, replies: [], turnScore: 0 };
      node.replies.push({ step, child });
      nodes.push(child);
    }
  }

  return nodes;
}

export function exactEndgame(game: ConnectFour): EndgameChoice[] | null {
  const remaining = maxMovesPerRound(game) - game.roundMoves;
  const horizon = game.config.mode === 'pop-out' ? 2 : 6;
  if (game.result !== 0 || remaining > horizon) return null;
  const nodes = buildTree(game);
  if (!nodes) return null;
  const root = present(nodes[0], 'endgame root');
  for (const node of nodes.reverse()) {
    const { result, turn } = node.game;
    if (result === 0)
      node.turnScore = Math.max(
        ...node.replies.map(({ child }) => -child.turnScore)
      );
    else node.turnScore = result === 3 ? 0 : result === turn ? 1 : -1;
  }
  return root.replies
    .map(
      ({ step, child }): EndgameChoice => ({
        ...step,
        forced:
          child.turnScore < 0 ? 'win' : child.turnScore > 0 ? 'loss' : 'draw',
        score: -child.turnScore,
      })
    )
    .sort((a, b) => b.score - a.score);
}
