import {
  decodeQuoridor,
  legalQuoridorActions,
  pawnMoves,
  type Quoridor,
  quoridorCell,
  quoridorCellName,
  quoridorDistance,
  quoridorGoal,
  quoridorMustPass,
  quoridorWall,
} from '@libs/quoridor-shared-ts/quoridor';
import type { QuoridorEvaluation } from '@libs/quoridor-shared-ts/quoridor-bot';
import {
  closestRivalDistance,
  quoridorFallbackSuggest,
  quoridorFirstSeatShare,
  quoridorMoveGrade,
  quoridorReviewTopic,
  quoridorWinningThreatCell,
} from '@libs/quoridor-shared-ts/quoridor-companion';
import { quoridorConnected } from '@libs/quoridor-shared-ts/quoridor-geometry';
import { QUORIDOR_SIDES } from '@libs/quoridor-shared-ts/quoridor-rules';
import { t } from '@lingui/core/macro';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { quoridorPlayerName } from '@pkgs/quoridor-board-client-ts/position';
import {
  type CompanionRemark,
  type CompanionSuggestion,
  type GameCompanion,
  type GameReviewer,
  isRegretted,
  type MoveVerdict,
  type ReviewRequest,
} from '@pkgs/turn-game-shared-ts/game-companion';
import type { GameCompanionTip } from '@pkgs/turn-game-shared-ts/game-presentation';
import type {
  GameSide,
  RecordedMove,
} from '@pkgs/turn-game-shared-ts/game-rules';

type QuoridorAnalysis = typeof import('@libs/quoridor-shared-ts/quoridor-bot');

const SLICE_ACTIONS = 24;
const analysisCache: {
  module: QuoridorAnalysis | null;
  pending: Promise<QuoridorAnalysis> | null;
} = { module: null, pending: null };

function ensureAnalysis(): Promise<QuoridorAnalysis> {
  if (analysisCache.module !== null)
    return Promise.resolve(analysisCache.module);
  analysisCache.pending ??= import(
    '@libs/quoridor-shared-ts/quoridor-bot'
  ).then((loaded) => {
    analysisCache.module = loaded;
    return loaded;
  });
  return analysisCache.pending;
}

function race(
  game: Quoridor,
  moves: readonly number[],
  start: number
): GameCompanionTip {
  const seat = game.turn;
  const own = quoridorDistance(game, seat);
  const jump = moves.find(
    (cell) =>
      !quoridorConnected(game.walls, start, cell) &&
      quoridorDistance(game, seat, cell) < own
  );
  if (jump !== undefined) {
    const landing = quoridorCellName(jump);
    return {
      topic: 'pathJump',
      mood: 'curious',
      message: t`You can jump to ${landing}. Does that shorten your route?`,
      cells: [landing],
    };
  }
  const rival = closestRivalDistance(game, seat);
  if ((game.remaining[seat] ?? 0) > 0 && (rival < own || !moves.length))
    return {
      topic: 'pathWalls',
      mood: 'thinking',
      message: moves.length
        ? t`Your route takes ${own} steps before jumps. A rival needs ${rival}. Can a wall slow them more than you?`
        : t`No pawn move is open. Check which wall helps you most.`,
    };
  return {
    topic: own < rival ? 'pathAhead' : own > rival ? 'pathBehind' : 'pathRace',
    mood: own < rival ? 'pleased' : 'calm',
    message: t`I count ${own} steps for you and ${rival} for your closest rival, before jumps.`,
  };
}

export function quoridorCompanionTip(
  position: string,
  viewer: GameSide
): GameCompanionTip | null {
  let game: Quoridor;
  try {
    game = decodeQuoridor(position);
  } catch {
    return null;
  }
  const seat = game.turn;
  const start = game.pawns[seat];
  if (
    game.winner !== null ||
    start === undefined ||
    QUORIDOR_SIDES[seat] !== viewer ||
    quoridorMustPass(game)
  )
    return null;
  const moves = pawnMoves(game);
  if (moves.some((cell) => quoridorGoal(game, seat, cell)))
    return {
      topic: 'pathWin',
      mood: 'delighted',
      urgent: true,
      message:
        game.mode === 'hill'
          ? t`You can reach the hill this turn. Check the route to e5.`
          : t`The far row is within reach. Which move wins the race?`,
      ...(game.mode === 'hill' ? { cells: ['e5'] } : {}),
    };
  const danger = game.pawns.find(
    (_, i) =>
      i !== seat &&
      pawnMoves(game, i).some((cell) => quoridorGoal(game, i, cell))
  );
  if (danger !== undefined) {
    const pawn = quoridorCellName(danger);
    return {
      topic: 'pathBlock',
      mood: 'alarmed',
      urgent: true,
      message: t`The pawn on ${pawn} has a winning move. Can you close that route?`,
      cells: [pawn],
    };
  }
  return race(game, moves, start);
}

function label(action: string): string {
  if (action === 'pass') return t`Pass`;
  const wall = quoridorWall(action);
  if (!wall) return action;
  const start = action.slice(0, 2);
  return wall.direction === 'h'
    ? t`Horizontal wall at ${start}`
    : t`Vertical wall at ${start}`;
}

function describeWall(game: Quoridor, choice: QuoridorEvaluation): string {
  const delays = choice.routes.map((distance, seat) =>
    seat === game.turn ? 0 : distance - quoridorDistance(game, seat)
  );
  const delay = Math.max(...delays);
  if (delay <= 0)
    return t`This wall leaves every rival’s shortest path unchanged.`;
  const delayedSeats = delays.filter((steps) => steps > 0).length;
  const pawn = quoridorCellName(
    present(game.pawns[delays.indexOf(delay)], 'slowed pawn')
  );
  const own =
    present(choice.routes[game.turn], 'own route') -
    quoridorDistance(game, game.turn);
  if (own > 0)
    return t`The wall slows the pawn on ${pawn}, but it lengthens your route too.`;
  if (delayedSeats > 1)
    return t`The wall forces ${delayedSeats} rivals onto longer detours while your path stays open.`;
  return t`The pawn on ${pawn} has to detour. Your shortest path stays open.`;
}

function explain(game: Quoridor, choice: QuoridorEvaluation): string {
  if (choice.action === 'pass')
    return t`No pawn move or wall is legal. Passing is the only option.`;
  if (choice.win)
    return game.mode === 'hill'
      ? t`That takes the hill on e5.`
      : t`That reaches the far row and wins the race.`;
  if (choice.winningReply !== null) {
    const nextSeat = (game.turn + 1) % game.pawns.length;
    if (choice.winningSeat === nextSeat || choice.winningSeat === null)
      return t`The next player can win immediately on ${choice.winningReply}.`;
    const threatName = quoridorPlayerName(game, choice.winningSeat);
    return t`${threatName} can win immediately on ${choice.winningReply}.`;
  }
  const danger = quoridorWinningThreatCell(game);
  if (danger !== undefined) {
    const cell = quoridorCellName(danger);
    return t`That closes the winning route to ${cell}.`;
  }
  return explainStep(game, choice);
}

function explainStep(game: Quoridor, choice: QuoridorEvaluation): string {
  const cell = quoridorCell(choice.action);
  if (cell === null) return describeWall(game, choice);
  const start = present(game.pawns[game.turn], 'starting pawn');
  const remaining = present(choice.routes[game.turn], 'own route');
  if (!quoridorConnected(game.walls, start, cell))
    return t`The jump gets past the neighboring pawn. Count the steps left before spending a wall.`;
  if (remaining === 1)
    return t`Only one step remains if the route stays clear.`;
  return t`The shortest route from here takes ${remaining} steps before jumps.`;
}

function verdictMood(regret: boolean, win: boolean): CompanionRemark['mood'] {
  if (regret) return 'concerned';
  return win ? 'delighted' : 'pleased';
}

function buildRemarks(args: {
  readonly topic: string;
  readonly mood: CompanionRemark['mood'];
  readonly message: string;
  readonly regret: boolean;
  readonly noteworthy: boolean;
}): MoveVerdict['remarks'] {
  if (!args.noteworthy) return [];
  return [
    {
      topic: args.topic,
      minimumTurns: 1,
      mood: args.mood,
      lines: [args.message],
      tone: args.regret ? 'critique' : 'praise',
    },
  ];
}

function buildVerdict(
  game: Quoridor,
  action: string,
  ply: number,
  choices: readonly QuoridorEvaluation[]
): MoveVerdict | null {
  const best = choices[0];
  const played = choices.find((entry) => entry.action === action);
  if (!best || !played) return null;
  const loss = best.score - played.score;
  const grade =
    choices.length === 1 ? 'forced' : quoridorMoveGrade(best, played, loss);
  const regret = isRegretted(grade);
  const message = explain(game, played);
  const mood = verdictMood(regret, played.win);
  const topic = quoridorReviewTopic(game, best, played);
  return {
    ply,
    side: present(QUORIDOR_SIDES[game.turn], 'side'),
    label: label(action),
    grade,
    firstSeatShare: quoridorFirstSeatShare(game, played),
    score: '',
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
    remarks: buildRemarks({
      topic,
      mood,
      message,
      regret,
      noteworthy: regret || played.win || grade === 'great',
    }),
  };
}

type PendingPly = {
  readonly game: Quoridor;
  readonly action: string;
  readonly actions: readonly string[];
  readonly evaluations: QuoridorEvaluation[];
  cursor: number;
};

function startPendingPly(move: RecordedMove): PendingPly {
  const game = decodeQuoridor(move.before);
  return {
    game,
    action: move.action ?? move.label,
    actions: legalQuoridorActions(game),
    evaluations: [],
    cursor: 0,
  };
}

function evaluateSlice(
  pending: PendingPly,
  analysis: QuoridorAnalysis,
  mode: 'quick' | 'deep',
  limit: number
): void {
  for (
    let count = 0;
    count < limit && pending.cursor < pending.actions.length;
    count++
  ) {
    const candidate = pending.actions[pending.cursor];
    pending.cursor += 1;
    if (candidate !== undefined)
      pending.evaluations.push(
        analysis.evaluateQuoridorAction(pending.game, candidate, mode)
      );
  }
}

function finishPendingPly(
  pending: PendingPly,
  plyNumber: number
): MoveVerdict | null {
  const sorted = [...pending.evaluations].sort((a, b) => b.score - a.score);
  return buildVerdict(pending.game, pending.action, plyNumber, sorted);
}

function createReviewer(request: ReviewRequest): GameReviewer {
  const from = Math.max(0, request.from ?? 0);
  const mode = request.quick === true ? 'quick' : 'deep';
  let ply = from;
  let pending: PendingPly | null = null;
  let ready: { readonly verdict: MoveVerdict | null } | null = null;
  ensureAnalysis().then(
    () => undefined,
    () => undefined
  );
  return {
    total: Math.max(0, request.moves.length - from),
    think: () => {
      if (ready !== null) return true;
      const move = request.moves[ply];
      if (move === undefined) {
        ready = { verdict: null };
        return true;
      }
      const analysis = analysisCache.module;
      if (analysis === null) return false;
      pending ??= startPendingPly(move);
      evaluateSlice(pending, analysis, mode, SLICE_ACTIONS);
      if (pending.cursor < pending.actions.length) return false;
      ply += 1;
      ready = { verdict: finishPendingPly(pending, ply) };
      pending = null;
      return true;
    },
    next: () => {
      if (ready !== null) {
        const verdict = ready.verdict;
        ready = null;
        return verdict;
      }
      const move = request.moves[ply];
      const analysis = analysisCache.module;
      if (move === undefined || analysis === null) return null;
      pending ??= startPendingPly(move);
      evaluateSlice(pending, analysis, mode, pending.actions.length);
      ply += 1;
      const verdict = finishPendingPly(pending, ply);
      pending = null;
      return verdict;
    },
  };
}

function nudgeFor(game: Quoridor, action: string, win: boolean): string {
  if (win) return t`Look for a step or jump that reaches the goal right away.`;
  if (quoridorWinningThreatCell(game) !== undefined)
    return t`Check whether any player can finish next turn before racing.`;
  if (quoridorWall(action) !== null)
    return t`Compare each rival’s shortest route—can a wall force a longer detour?`;
  return t`Check for a winning step for each player before comparing routes.`;
}

function suggestPosition(position: string): CompanionSuggestion | null {
  const game = decodeQuoridor(position);
  if (game.winner !== null) return null;
  const analysis = analysisCache.module;
  if (analysis === null) {
    ensureAnalysis().then(
      () => undefined,
      () => undefined
    );
    const action = quoridorFallbackSuggest(game);
    if (action === null) return null;
    const name = label(action);
    const targetCell = quoridorCell(action);
    const isWin =
      targetCell !== null && quoridorGoal(game, game.turn, targetCell);
    return {
      action,
      label: name,
      steps: [nudgeFor(game, action, isWin), name],
    };
  }
  const best = analysis.evaluateQuoridor(game)[0];
  if (!best) return null;
  const name = label(best.action);
  return {
    action: best.action,
    label: name,
    steps: [
      nudgeFor(game, best.action, best.win),
      `${name}. ${explain(game, best)}`,
    ],
  };
}

function viewerOutlook(
  position: string,
  viewer: GameSide
): GameCompanionTip | null {
  try {
    const game = decodeQuoridor(position);
    const seat = QUORIDOR_SIDES.indexOf(viewer);
    if (seat < 0 || seat >= game.pawns.length || game.winner !== null)
      return null;
    const own = quoridorDistance(game, seat);
    const rival = closestRivalDistance(game, seat);
    return {
      topic:
        own < rival ? 'pathAhead' : own > rival ? 'pathBehind' : 'pathRace',
      mood: own < rival ? 'pleased' : 'curious',
      message: t`I count ${own} steps for you and ${rival} for your closest rival, before jumps.`,
    };
  } catch {
    return null;
  }
}

function guide(tip?: GameCompanionTip | null): CompanionRemark {
  return {
    topic: tip?.topic ?? 'pathRace',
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

export async function loadQuoridorCompanion(): Promise<GameCompanion> {
  await ensureAnalysis();
  return quoridorCompanion;
}

export const quoridorCompanion: GameCompanion = {
  review: createReviewer,
  suggest: suggestPosition,
  greet: () => guide(),
  watch: (position) => {
    const side = present(QUORIDOR_SIDES[decodeQuoridor(position).turn], 'side');
    const tip = quoridorCompanionTip(position, side);
    return tip?.urgent ? [guide(tip)] : [];
  },
  outlook: (position, viewer) =>
    guide(
      quoridorCompanionTip(position, viewer) ?? viewerOutlook(position, viewer)
    ),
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
