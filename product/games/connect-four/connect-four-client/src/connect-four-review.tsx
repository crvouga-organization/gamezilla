import { t } from '@lingui/core/macro';
import {
  type CompanionRemark,
  type GameCompanion,
  isRegretted,
  type MoveGrade,
  type MoveVerdict,
  type ReviewRequest,
} from '@platform/turn-game-shared/game-companion';
import type { GameCompanionTip } from '@platform/turn-game-shared/game-presentation';
import type { RecordedMove } from '@platform/turn-game-shared/game-rules';
import {
  type ConnectFour,
  decodeConnectFour,
  dropDisc,
  playStep,
  winningDrops,
} from '@product/connect-four-shared/connect-four';
import {
  type Analysis,
  analyzeConnectFour,
  type Choice,
  choicesFor,
  connectFourSearch,
} from '@product/connect-four-shared/connect-four-analysis';
import { isDefaultConfig } from '@product/connect-four-shared/connect-four-config';
import {
  type EndgameChoice,
  exactEndgame,
} from '@product/connect-four-shared/connect-four-endgame';
import {
  type ConnectFourStep,
  formatRulesAction,
} from '@product/connect-four-shared/connect-four-steps';
import {
  stepOutcome,
  winningSteps,
} from '@product/connect-four-shared/connect-four-variants';
import {
  connectFourCompanionTip,
  opposingWins,
} from './connect-four-companion';
import { connectFourHint } from './connect-four-hints';

type ReviewedChoice = Choice | EndgameChoice;
function choiceLabel(choice: ConnectFourStep) {
  const column = choice.column + 1;
  return choice.kind === 'pop' ? t`Pop column ${column}` : t`Column ${column}`;
}
function ratingLabels(game: ConnectFour, choice: ConnectFourStep) {
  const column = choice.column + 1;
  if (choice.kind === 'drop' && game.config.mode === 'pop-out')
    return { label: t`Drop in column ${column}`, short: t`Drop ${column}` };
  const short = choice.kind === 'pop' ? t`Pop ${column}` : String(column);
  return { label: choiceLabel(choice), short };
}

function advantage(drop: ReviewedChoice): number {
  if (drop.forced === 'draw') return 0.5;
  if (drop.forced !== null) return drop.forced === 'win' ? 1 : 0;
  return 0.5 + 0.4 * Math.tanh(drop.score / 160);
}

export function columnRatings(game: ConnectFour) {
  const order = (step: ConnectFourStep) =>
    step.column * 2 + Number(step.kind === 'pop');
  return choicesFor(game, 5)
    .sort((a, b) => order(a) - order(b))
    .map((choice) => ({
      ...ratingLabels(game, choice),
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

function explainLoss(next: ConnectFour) {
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
  if (drop.forced === 'loss') return explainLoss(next);
  if (next.result === 3 && game.config.targetWins > 1)
    return t`The series ends in a draw at the round limit.`;
  if (next.result === 3 || next.round !== game.round)
    return t`This round ends in a draw.`;
  return explainContinuation(game, next, drop);
}

function explainContinuation(
  game: ConnectFour,
  next: ConnectFour,
  drop: Choice
) {
  const pop = opposingWins(game).find((step) => step.kind === 'pop');
  if (pop && winningSteps(next).length === 0) {
    const reply = playStep(next, pop);
    if (reply && stepOutcome(next, reply) === game.turn)
      return t`If they pop column ${pop.column + 1} now, you win the round.`;
    return t`Now popping column ${pop.column + 1} won’t complete their line.`;
  }
  return drop.kind === 'pop'
    ? t`Removing the bottom disc shifts the entire column down.`
    : t`This drop leaves no immediate winning reply.`;
}

function popReason(game: ConnectFour, step: ConnectFourStep) {
  if (step.kind !== 'pop') return '';
  const next = playStep(game, step);
  if (!next || next.result === 3) return '';
  const finish =
    next.round === game.round
      ? next
      : playStep({ ...game, config: { ...game.config, targetWins: 1 } }, step);
  const alignment = finish?.lastPopAlignment;
  if (alignment === 'both')
    return t`Both players make a line. The player who popped wins the round.`;
  if (alignment === 'opponent')
    return t`The pop completes only the opponent’s line. They win the round.`;
  if (alignment === 'mover')
    return game.connect === 5
      ? t`The shift connects five of your discs.`
      : t`The shift connects four of your discs.`;
  return '';
}

function explain(game: ConnectFour, drop: ReviewedChoice): string {
  const pop = popReason(game, drop);
  if (pop)
    return drop.forced === 'win'
      ? [pop, alternateWin(game, drop)].filter(Boolean).join(' ')
      : pop;
  if (!('mateInPlies' in drop)) return explainExact(drop);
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

function explainExact(drop: EndgameChoice) {
  if (drop.forced === 'win') return t`This move forces a win.`;
  if (drop.forced === 'draw')
    return t`This move secures a draw with best play.`;
  return t`The opponent can force a win from here.`;
}

function explainThreats(
  game: ConnectFour,
  drop: Choice,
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

function popOutAction(kind: ConnectFourStep['kind'], columns: number[]) {
  const list = columns.join(', ');
  const where = columns.length === 1 ? t`column ${list}` : t`columns ${list}`;
  return kind === 'pop' ? t`Popping ${where}` : t`Dropping in ${where}`;
}

function exactGroup(group: readonly EndgameChoice[], popOut: boolean) {
  const move = group[0];
  if (!move) return '';
  const columns = group.map((choice) => choice.column + 1);
  if (popOut) {
    const action = popOutAction(move.kind, columns);
    if (move.forced === 'win') return t`${action} wins`;
    if (move.forced === 'draw') return t`${action} draws`;
    return t`${action} loses`;
  }
  const list = columns.join(', ');
  if (group.length === 1) {
    if (move.forced === 'win') return t`Column ${list} wins`;
    if (move.forced === 'draw') return t`Column ${list} draws`;
    return t`Column ${list} loses`;
  }
  if (move.forced === 'win') return t`Columns ${list} win`;
  if (move.forced === 'draw') return t`Columns ${list} draw`;
  return t`Columns ${list} lose`;
}

function exactChoices(game: ConnectFour, choices: readonly EndgameChoice[]) {
  const popOut = game.config.mode === 'pop-out';
  const labels = [t`With best play`];
  for (const outcome of ['win', 'draw', 'loss'] as const) {
    const group = choices.filter((choice) => choice.forced === outcome);
    for (const kind of ['drop', 'pop'] as const) {
      const label = exactGroup(
        group.filter((step) => step.kind === kind),
        popOut
      );
      if (label) labels.push(label);
    }
  }
  return labels.join(' · ');
}

function endgameAdvice(best: EndgameChoice) {
  const column = best.column + 1;
  if (best.forced === 'loss') return t`Every move loses with best play.`;
  if (best.forced === 'draw')
    return best.kind === 'pop'
      ? t`Pop column ${column} to secure a draw.`
      : t`Drop in column ${column} to secure a draw.`;
  return best.kind === 'pop'
    ? t`Pop column ${column} to force a win.`
    : t`Drop in column ${column} to force a win.`;
}

export function practiceEndgame(game: ConnectFour) {
  const choices = exactEndgame(game);
  const best = choices?.[0];
  if (!choices || !best) return null;
  return {
    step:
      best.forced === 'loss' ? null : { kind: best.kind, column: best.column },
    text: endgameAdvice(best),
    clue:
      best.forced === 'draw'
        ? t`You can hold a draw. Which move keeps your opponent from forcing a win?`
        : best.forced === 'win'
          ? t`You can force a win. Check your opponent’s strongest reply to each move.`
          : t`Every move loses with best play. How would your opponent finish?`,
    summary: exactChoices(game, choices),
  };
}

function reviewScore(played: ReviewedChoice) {
  if (!('mateInPlies' in played)) {
    if (played.forced === 'win') return t`Forced win`;
    if (played.forced === 'draw') return t`Draw`;
    return t`Forced loss`;
  }
  if (played.mateInPlies === null) return '';
  const turns =
    played.mateInPlies === 1 ? t`1 turn` : t`${played.mateInPlies} turns`;
  return played.forced === 'win'
    ? t`Winning line · ${turns}`
    : t`Losing line · ${turns}`;
}

function verdictFor(
  game: ConnectFour,
  action: string,
  ply: number,
  analysis: Analysis
): MoveVerdict | null {
  const { choices } = analysis;
  const best = choices[0];
  const played = choices.find(
    (drop) => formatRulesAction(game.config, drop) === action
  );
  if (!best || !played) return null;
  const share = advantage(played);
  const loss = advantage(best) - share;
  const grade = classify(choices, best, played, loss);
  const regret = isRegretted(grade);

  const message = analysis.exact
    ? [popReason(game, played), exactChoices(game, analysis.choices)]
        .filter(Boolean)
        .join(' ')
    : explain(game, played);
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

function reviewMode({ moves, quick }: ReviewRequest) {
  const last = moves.at(-1);
  return quick
    ? 'quick'
    : last && decodeConnectFour(last.after).result !== 0
      ? 'finished'
      : 'standard';
}

function describe(move: RecordedMove, ply: number, analysis: Analysis) {
  const action = move.action ?? String(Number(move.label) - 1);
  return verdictFor(decodeConnectFour(move.before), action, ply, analysis);
}

const review: GameCompanion['review'] = (request) => {
  const { moves, from = 0 } = request;
  const mode = reviewMode(request);
  let ply = from;
  return {
    total: moves.length,
    think: () => true,
    next: () => {
      const move = moves[ply];
      if (!move) return null;
      ply++;
      return describe(move, ply, analyzeConnectFour(move.before, mode));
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

function suggest(position: string, analysis: Analysis) {
  const game = decodeConnectFour(position);
  if (analysis.exact) return null;
  const best = analysis.choices[0];
  if (!best) return null;
  return connectFourHint(game, best, {
    label: choiceLabel(best),
    reason: explain(game, best),
  });
}

export const connectFourCompanion: GameCompanion = {
  tasks: connectFourSearch.tasks({
    mode: reviewMode,
    verdict: describe,
    hint: suggest,
  }),
  review,
  suggest: (position) =>
    suggest(position, analyzeConnectFour(position, 'hint')),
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
