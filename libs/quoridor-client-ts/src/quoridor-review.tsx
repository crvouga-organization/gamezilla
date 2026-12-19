import {
  decodeQuoridor,
  pawnMoves,
  type Quoridor,
  quoridorCell,
  quoridorCellName,
  quoridorCenter,
  quoridorDistance,
  quoridorGoal,
  quoridorWall,
} from '@libs/quoridor-shared-ts/quoridor';
import {
  evaluateQuoridor,
  type QuoridorEvaluation,
} from '@libs/quoridor-shared-ts/quoridor-bot';
import { quoridorConnected } from '@libs/quoridor-shared-ts/quoridor-geometry';
import { QUORIDOR_SIDES } from '@libs/quoridor-shared-ts/quoridor-rules';
import { t } from '@lingui/core/macro';
import { present } from '@pkgs/assert-root-shared-ts/present';
import {
  type CompanionRemark,
  type GameCompanion,
  isRegretted,
  type MoveGrade,
  type MoveVerdict,
} from '@pkgs/turn-game-shared-ts/game-companion';
import type { GameCompanionTip } from '@pkgs/turn-game-shared-ts/game-presentation';
import { quoridorCompanionTip } from './quoridor-companion';

function label(action: string): string {
  if (action === 'pass') return t`Pass`;
  const wall = quoridorWall(action);
  if (!wall) return action;
  const start = action.slice(0, 2);
  return wall.direction === 'h'
    ? t`Horizontal wall at ${start}`
    : t`Vertical wall at ${start}`;
}

function firstSeatShare(game: Quoridor, played: QuoridorEvaluation): number {
  if (played.win) return game.turn === 0 ? 1 : 0;
  const next = (game.turn + 1) % game.pawns.length;
  if (played.winningReply) return next === 0 ? 1 : 0;
  const weights = played.routes.map((distance, player) => {
    const order = (player - next + game.pawns.length) % game.pawns.length;
    return Math.exp(-(distance + order / game.pawns.length) / 2);
  });
  return (
    present(weights[0], 'first weight') /
    weights.reduce((sum, weight) => sum + weight, 0)
  );
}

function classify(
  best: QuoridorEvaluation,
  played: QuoridorEvaluation,
  loss: number
): MoveGrade {
  if (best.win) return played.win ? 'great' : 'miss';
  if (played.winningReply && !best.winningReply) return 'blunder';
  if (loss === 0) return 'best';
  if (loss >= 2) return 'mistake';
  if (loss >= 1) return 'inaccuracy';
  return loss <= 0.5 ? 'excellent' : 'good';
}

function describeWall(game: Quoridor, choice: QuoridorEvaluation): string {
  const delays = choice.routes.map((distance, seat) =>
    seat === game.turn ? 0 : distance - quoridorDistance(game, seat)
  );
  const delay = Math.max(...delays);
  if (delay === 0)
    return t`This wall spent a reserve without lengthening any rival’s shortest path.`;
  const pawn = quoridorCellName(
    present(game.pawns[delays.indexOf(delay)], 'slowed pawn'),
    game.size
  );
  const own =
    present(choice.routes[game.turn], 'own route') -
    quoridorDistance(game, game.turn);
  if (own > 0)
    return t`The wall slows the pawn on ${pawn}, but it lengthens your route too.`;
  return t`The pawn on ${pawn} has to detour. Your shortest path stays open.`;
}

function explain(game: Quoridor, choice: QuoridorEvaluation): string {
  if (choice.action === 'pass')
    return t`No pawn move or wall is legal. Passing is the only option.`;
  if (choice.win) {
    const hillCell = quoridorCellName(quoridorCenter(game.size), game.size);
    return game.mode === 'hill'
      ? t`That takes the hill on ${hillCell}.`
      : game.mode === 'four'
        ? t`That reaches the opposite edge and wins the race.`
        : t`That reaches the far row and wins the race.`;
  }
  const reply = choice.winningReply;
  if (reply) return t`The next player can win immediately on ${reply}.`;
  const next = (game.turn + 1) % game.pawns.length;
  const danger = pawnMoves(game, next).find((cell) =>
    quoridorGoal(game, next, cell)
  );
  if (danger !== undefined) {
    const cell = quoridorCellName(danger, game.size);
    return t`That blocks the immediate win on ${cell}.`;
  }
  const cell = quoridorCell(choice.action, game.size);
  if (cell === null) return describeWall(game, choice);
  const start = present(game.pawns[game.turn], 'starting pawn');
  const remaining = present(choice.routes[game.turn], 'own route');
  if (!quoridorConnected(game.walls, start, cell, game.size))
    return t`The jump gets past the neighboring pawn. Count the steps left before spending a wall.`;
  if (remaining === 1)
    return t`Only one step remains if the route stays clear.`;
  return t`The shortest route from here takes ${remaining} steps before jumps.`;
}

function routeScore(choice: QuoridorEvaluation) {
  const [south, ...rivals] = choice.routes;
  const margin = Math.min(...rivals) - present(south, 'South route');
  const delta = margin > 0 ? '+' + String(margin) : String(margin);
  return Math.abs(margin) === 1
    ? t`South ${delta} step`
    : t`South ${delta} steps`;
}

function reviewMood(regret: boolean, played: QuoridorEvaluation) {
  return regret ? 'concerned' : played.win ? 'delighted' : 'pleased';
}

export function quoridorVerdict(
  game: Quoridor,
  action: string,
  ply: number
): MoveVerdict | null {
  const choices = evaluateQuoridor(game);
  const best = choices[0];
  const played = choices.find((entry) => entry.action === action);
  if (!best || !played) return null;
  const loss = best.score - played.score;
  const grade = choices.length === 1 ? 'forced' : classify(best, played, loss);
  const regret = isRegretted(grade);
  const message =
    grade === 'miss'
      ? t`Missed win on ${best.action}. ${explain(game, played)}`
      : explain(game, played);
  const mood = reviewMood(regret, played);
  return {
    ply,
    side: present(QUORIDOR_SIDES[game.turn], 'side'),
    label: label(action),
    grade,
    firstSeatShare: firstSeatShare(game, played),
    score: routeScore(played),
    accuracy: Math.round(100 * Math.exp(-loss / 5)),
    better: regret
      ? {
          action: best.action,
          label: label(best.action),
          reason: explain(game, best),
        }
      : null,
    message,
    mood,
    remarks:
      regret || played.win
        ? [
            {
              topic: `route-${grade}`,
              minimumTurns: 1,
              mood,
              lines: [message],
              tone: regret ? 'critique' : 'praise',
            },
          ]
        : [],
  };
}

function guide(tip?: GameCompanionTip | null): CompanionRemark {
  return {
    topic: tip?.topic ?? 'routePlan',
    ...(tip?.cells ? { cells: tip.cells } : {}),
    mood: tip?.mood ?? 'curious',
    lines: [
      tip?.message ??
        t`Compare the shortest routes before placing a wall. A jump can change the race.`,
    ],
    minimumTurns: 0,
    tone: 'guide',
  };
}

export const quoridorCompanion: GameCompanion = {
  review: ({ moves, from = 0 }) => {
    let ply = from;
    return {
      total: moves.length,
      think: () => true,
      next: () => {
        const move = moves[ply];
        if (!move) return null;
        ply++;
        return quoridorVerdict(
          decodeQuoridor(move.before),
          move.action ?? move.label,
          ply
        );
      },
    };
  },
  suggest: (position) => {
    const game = decodeQuoridor(position);
    const best = evaluateQuoridor(game)[0];
    if (!best) return null;
    const name = label(best.action);
    return {
      action: best.action,
      label: name,
      steps: [
        t`Check for a winning step for each player before comparing routes.`,
        `${name}. ${explain(game, best)}`,
      ],
    };
  },
  greet: () => guide(),
  watch: (position) => {
    const side = present(QUORIDOR_SIDES[decodeQuoridor(position).turn], 'side');
    const tip = quoridorCompanionTip(position, side);
    return tip?.urgent ? [guide(tip)] : [];
  },
  outlook: (position, viewer) => guide(quoridorCompanionTip(position, viewer)),
  reading: () => ({
    mood: 'thinking',
    message: t`Checking pawn routes, jumps and legal walls…`,
  }),
  recap: ({ verdicts, viewer }) => {
    const turning = verdicts.find(
      (move) => move.better && (!viewer || viewer === move.side)
    );
    if (turning) {
      const ply = turning.ply;
      return {
        mood: 'curious',
        message: t`Revisit move ${ply} and compare the two routes.`,
      };
    }
    return {
      mood: 'pleased',
      message: t`Follow the race move by move to see where the lead changed.`,
    };
  },
};
