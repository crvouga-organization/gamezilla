import { type Card, cardLabel } from '@libs/hearts-shared-ts/hearts-cards';
import {
  decodeHearts,
  type HeartsSide,
  seatOfSide,
} from '@libs/hearts-shared-ts/hearts-position';
import { trickResponses } from '@libs/hearts-shared-ts/hearts-responses';
import { heartsRules } from '@libs/hearts-shared-ts/hearts-rules';
import type { LessonStep } from '@libs/how-to-play-client-ts/lesson';
import { plural, t } from '@lingui/core/macro';

type Tactic = {
  readonly side: HeartsSide;
  readonly hand: readonly Card[];
  readonly goal: 'duck' | 'shed';
  readonly reply?: Card | undefined;
};

function assess(tactic: Tactic, position: string, action: string) {
  const game = decodeHearts(position);
  if (!game) return null;
  const held = tactic.hand.filter((card) => !game.plays.includes(card));
  const choices = trickResponses(game, seatOfSide(tactic.side), held);
  const chosen = choices.find((choice) => choice.card === action);
  const safe = choices.filter((choice) => !choice.ahead);
  const alternative = safe.sort((a, b) => b.penalty - a.penalty)[0];
  if (!chosen || !alternative) return null;
  const accepted =
    !chosen.ahead &&
    (tactic.goal === 'duck' || chosen.penalty === alternative.penalty);
  return { chosen, alternative, accepted };
}

function points(value: number) {
  return plural(value, { one: '# point', other: '# points' });
}

function feedback(result: ReturnType<typeof assess>) {
  if (!result || result.accepted) return null;
  const { chosen, alternative } = result;
  const card = cardLabel(chosen.card);
  const other = cardLabel(alternative.card);
  const total = points(chosen.points);
  if (chosen.ahead) {
    if (chosen.complete)
      return t`${card} wins this trick and takes ${total}. Play ${other} to leave those points with the winner.`;
    return t`${card} puts you ahead with ${total} on the table so far. Play ${other} to stay below the lead.`;
  }
  const less = points(chosen.penalty);
  const more = points(alternative.penalty);
  return t`${card} stays out of the lead and sheds ${less}. You can shed ${more} just as safely with ${other}.`;
}

export function practiceTactic(
  tactic: Tactic
): Pick<LessonStep, 'play' | 'mistakePrompt' | 'reachedGoal'> {
  const count = tactic.reply ? 2 : 1;
  return {
    play(position, action, index) {
      if (index >= count || !assess(tactic, position, action)?.accepted)
        return null;
      const after = heartsRules.play(position, action, '', [])?.position;
      if (!after) return null;
      return index === 0 && tactic.reply
        ? (heartsRules.play(after, tactic.reply, '', [])?.position ?? null)
        : after;
    },
    reachedGoal: (_, moves) => moves === count,
    mistakePrompt: (action, position) =>
      feedback(assess(tactic, position, action)),
  };
}
