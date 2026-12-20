import {
  type ConnectFour,
  decodeConnectFour,
  dropDisc,
  playStep,
  winningDrops,
} from '@libs/connect-four-shared-ts/connect-four';
import {
  type DropEvaluation,
  evaluateDrops,
} from '@libs/connect-four-shared-ts/connect-four-bot';
import { isDefaultConfig } from '@libs/connect-four-shared-ts/connect-four-config';
import {
  type EndgameChoice,
  exactEndgame,
} from '@libs/connect-four-shared-ts/connect-four-endgame';
import {
  type ConnectFourStep,
  formatRulesAction,
} from '@libs/connect-four-shared-ts/connect-four-steps';
import { evaluateVariantSteps } from '@libs/connect-four-shared-ts/connect-four-variant-bot';
import { winningSteps } from '@libs/connect-four-shared-ts/connect-four-variants';
import { t } from '@lingui/core/macro';
import {
  type CompanionRemark,
  type GameCompanion,
  isRegretted,
  type MoveGrade,
  type MoveVerdict,
} from '@pkgs/turn-game-shared-ts/game-companion';
import type { GameCompanionTip } from '@pkgs/turn-game-shared-ts/game-presentation';
import { connectFourCompanionTip } from './connect-four-companion';

type Choice = DropEvaluation & ConnectFourStep;
type ReviewedChoice = Choice | EndgameChoice;
function choicesFor(game: ConnectFour, quick: boolean): Choice[] {
  if (!isDefaultConfig(game.config)) return evaluateVariantSteps(game);
  return evaluateDrops(game, quick ? 3 : 5).map((drop) => ({
    ...drop,
    kind: 'drop',
  }));
}
function choiceLabel(choice: ConnectFourStep) {
  const column = choice.column + 1;
  return choice.kind === 'pop' ? t`Pop column ${column}` : t`Column ${column}`;
}
function shortLabel(choice: ConnectFourStep) {
  return choice.kind === 'pop'
    ? t`Pop ${choice.column + 1}`
    : String(choice.column + 1);
}

function advantage(drop: ReviewedChoice): number {
  if (drop.forced === 'draw') return 0.5;
  if (drop.forced !== null) return drop.forced === 'win' ? 1 : 0;
  return 0.5 + 0.4 * Math.tanh(drop.score / 160);
}

export function columnRatings(game: ConnectFour) {
  return choicesFor(game, false)
    .sort((a, b) => a.column - b.column)
    .map((choice) => ({
      label: choiceLabel(choice),
      short: shortLabel(choice),
      value: Math.round(100 * advantage(choice)),
      result:
        choice.forced === 'win'
          ? t`Win`
          : choice.forced === 'loss'
            ? t`Loss`
            : t`Estimate`,
    }));
}

function classify(
  choices: readonly ReviewedChoice[],
  best: ReviewedChoice,
  played: ReviewedChoice,
  loss: number
): MoveGrade {
  if (choices.length === 1) return 'forced';
  if (played.forced === 'loss' && best.forced !== 'loss') return 'blunder';
  if (best.forced === 'win' && played.forced !== 'win') return 'miss';
  if (played.score === best.score) {
    if (played.forced === 'win' && choices[1]?.forced !== 'win') return 'great';
    return 'best';
  }
  return gradeByLoss(loss);
}

function gradeByLoss(loss: number): MoveGrade {
  if (loss >= 0.25) return 'mistake';
  if (loss >= 0.12) return 'inaccuracy';
  return loss < 0.05 ? 'excellent' : 'good';
}

export function alternateWin(game: ConnectFour, played: ConnectFourStep) {
  const other = winningSteps(game).find(
    (step) => step.column !== played.column || step.kind !== played.kind
  );
  if (!other) return '';
  const column = other.column + 1;
  return other.kind === 'pop'
    ? t`Popping column ${column} also wins.`
    : t`Dropping in column ${column} also wins.`;
}

function explainWin(game: ConnectFour, drop: Choice) {
  if (drop.mateInPlies === 3)
    return t`After any reply, you win the round by your next turn.`;
  if (drop.mateInPlies !== 1) return t`Every legal reply completes your line.`;
  const win =
    game.connect === 5
      ? t`That completes five in a row.`
      : t`That completes four in a row.`;
  return [win, alternateWin(game, drop)].filter(Boolean).join(' ');
}

function explainLoss(next: ConnectFour, drop: Choice) {
  if (drop.mateInPlies === 1)
    return t`The shift completes the opponent’s line.`;
  const reply = winningSteps(next)[0];
  if (!reply) return t`The opponent can win on the next turn.`;
  const column = reply.column + 1;
  return reply.kind === 'pop'
    ? t`The opponent can win by popping column ${column}.`
    : t`The opponent can win by dropping in column ${column}.`;
}

function explainVariant(game: ConnectFour, drop: Choice): string {
  if (drop.forced === 'win') return explainWin(game, drop);
  const next = playStep(game, drop);
  if (!next) return '';
  if (drop.forced === 'loss') return explainLoss(next, drop);
  if (next.result === 3 && game.config.targetWins > 1)
    return t`The series ends in a draw at the round limit.`;
  if (next.result === 3 || next.round !== game.round)
    return t`This round ends in a draw.`;
  return drop.kind === 'pop'
    ? t`Removing the bottom disc shifts the entire column down.`
    : t`This drop leaves no immediate winning reply.`;
}

function explain(game: ConnectFour, drop: ReviewedChoice): string {
  if (!('mateInPlies' in drop)) {
    if (drop.forced === 'win') return t`This move forces a win.`;
    if (drop.forced === 'draw')
      return t`This move secures a draw with best play.`;
    return t`The opponent can force a win from here.`;
  }
  if (!isDefaultConfig(game.config)) return explainVariant(game, drop);
  const next = dropDisc(game, drop.column);
  if (!next) return '';
  if (next.result === game.turn)
    return [t`That completes four in a row.`, alternateWin(game, drop)]
      .filter(Boolean)
      .join(' ');
  if (next.result === 3) return t`The last space fills the board for a draw.`;
  const reply = winningDrops(next)[0];
  if (reply !== undefined) {
    const target = reply + 1;
    return reply === drop.column
      ? t`That supports a winning disc right above it in column ${target}.`
      : t`That leaves a winning drop in column ${target}.`;
  }
  return explainThreats(game, drop, next);
}

function explainThreats(
  game: ConnectFour,
  drop: DropEvaluation,
  next: ConnectFour
): string {
  const [first, second] = winningDrops(next, game.turn);
  if (first !== undefined && second !== undefined) {
    const a = first + 1;
    const b = second + 1;
    return t`Columns ${a} and ${b} both win next turn. Only one can be blocked.`;
  }
  if (drop.forced === 'win') return t`Every reply leads to a forced win.`;
  if (drop.forced === 'loss') return t`The opponent can force a win from here.`;
  if (winningDrops(game, next.turn).includes(drop.column))
    return t`That closes the gap before the opponent can make four.`;
  if (first !== undefined) {
    const target = first + 1;
    return t`The opponent has to defend column ${target} next.`;
  }
  if (drop.column === 3)
    return t`A center disc can join any horizontal four on its row.`;
  const column = drop.column + 1;
  return t`Trace the diagonals through column ${column} and check which gaps can be filled next.`;
}

function exactChoices(choices: readonly EndgameChoice[]) {
  const labels = (result: EndgameChoice['forced']) =>
    choices
      .filter((choice) => choice.forced === result)
      .map(shortLabel)
      .join(', ');
  const wins = labels('win');
  const draws = labels('draw');
  const losses = labels('loss');
  return [
    t`With best play`,
    wins && t`Win ${wins}`,
    draws && t`Draw ${draws}`,
    losses && t`Loss ${losses}`,
  ]
    .filter(Boolean)
    .join(' · ');
}

function reviewScore(played: ReviewedChoice) {
  if (!('mateInPlies' in played)) {
    if (played.forced === 'win') return t`Forced win`;
    if (played.forced === 'draw') return t`Draw`;
    return t`Forced loss`;
  }
  if (played.mateInPlies === null) return '';
  return played.forced === 'win'
    ? t`Winning line · ${played.mateInPlies} turns`
    : t`Losing line · ${played.mateInPlies} turns`;
}

function verdictFor(
  game: ConnectFour,
  action: string,
  ply: number,
  mode: 'quick' | 'standard' | 'finished'
): MoveVerdict | null {
  const exact = mode === 'finished' ? exactEndgame(game) : null;
  const choices = exact ?? choicesFor(game, mode === 'quick');
  const best = choices[0];
  const played = choices.find(
    (drop) => formatRulesAction(game.config, drop) === action
  );
  if (!best || !played) return null;
  const share = advantage(played);
  const loss = advantage(best) - share;
  const grade = classify(choices, best, played, loss);
  const regret = isRegretted(grade);

  const message = exact ? exactChoices(exact) : explain(game, played);
  const alternative = best.column + 1;
  return {
    ply,
    side: game.turn === 1 ? 'white' : 'black',
    label: choiceLabel(played),
    grade,
    firstSeatShare: game.turn === 1 ? share : 1 - share,
    score: reviewScore(played),
    accuracy: Math.round(100 * (1 - loss)),
    better: regret
      ? {
          action: formatRulesAction(game.config, best),
          label:
            best.kind === 'pop' ? choiceLabel(best) : t`column ${alternative}`,
          reason: explain(game, best),
        }
      : null,
    ...feedback(message, grade, regret),
  };
}

function feedback(
  message: string,
  grade: MoveGrade,
  regret: boolean
): Pick<MoveVerdict, 'message' | 'mood' | 'remarks'> {
  const mood = regret
    ? 'concerned'
    : grade === 'great'
      ? 'delighted'
      : 'pleased';
  return {
    message,
    mood,
    remarks:
      regret || grade === 'great'
        ? [
            {
              topic: `disc-${grade}`,
              minimumTurns: 1,
              mood,
              lines: [message],
              tone: regret ? 'critique' : 'praise',
            },
          ]
        : [],
  };
}

const review: GameCompanion['review'] = ({
  moves,
  from = 0,
  quick = false,
}) => {
  const last = moves.at(-1);
  const mode = quick
    ? 'quick'
    : last && decodeConnectFour(last.after).result !== 0
      ? 'finished'
      : 'standard';
  let ply = from;
  return {
    total: moves.length,
    think: () => true,
    next: () => {
      const move = moves[ply];
      if (!move) return null;
      ply++;
      const action = move.action ?? String(Number(move.label) - 1);
      return verdictFor(decodeConnectFour(move.before), action, ply, mode);
    },
  };
};

function guide(tip: GameCompanionTip): CompanionRemark {
  return {
    topic: tip.topic,
    ...(tip.cells ? { cells: tip.cells } : {}),
    mood: tip.mood,
    lines: [tip.message],
    minimumTurns: 0,
    tone: 'guide',
  };
}

function generalTip(): CompanionRemark {
  return guide({
    topic: 'discPlan',
    mood: 'curious',
    message: t`Look for three in a row on both sides before you drop.`,
  });
}

export const connectFourCompanion: GameCompanion = {
  review,
  suggest: (position) => {
    const game = decodeConnectFour(position);
    const best = choicesFor(game, false)[0];
    if (!best) return null;
    const label = choiceLabel(best);
    return {
      action: formatRulesAction(game.config, best),
      label,
      steps: [
        game.config.mode === 'pop-out'
          ? t`Check both drops and pops for a winning line.`
          : t`Check for a winning drop, then look for a threat to block.`,
        `${label}. ${explain(game, best)}`,
      ],
    };
  },
  greet: generalTip,
  watch: (position) => {
    const game = decodeConnectFour(position);
    const tip = connectFourCompanionTip(
      position,
      game.turn === 1 ? 'white' : 'black'
    );
    return tip?.urgent ? [guide(tip)] : [];
  },
  outlook: (position, viewer) => {
    const tip = connectFourCompanionTip(position, viewer);
    return tip ? guide(tip) : generalTip();
  },
  reading: () => ({
    mood: 'thinking',
    message: t`Checking each move and the replies it allows…`,
  }),
  recap: ({ verdicts, viewer }) => {
    const turning = verdicts.find(
      (move) => move.better && (viewer === null || viewer === move.side)
    );
    if (turning) {
      const ply = turning.ply;
      return {
        mood: 'curious',
        message: t`Revisit move ${ply}. Compare the threats before and after that move.`,
      };
    }
    return {
      mood: 'pleased',
      message: t`Step through the moves to see how each player built up threats.`,
    };
  },
};
