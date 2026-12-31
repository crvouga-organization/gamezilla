import { plural, t } from '@lingui/core/macro';
import { present } from '@platform/assert-shared/present';
import { deferredComponent } from '@platform/async-client/deferred-component';
import { cardLabel } from '@product/hearts-shared/card-values';
import { type Card, parseCards } from '@product/hearts-shared/hearts-cards';
import { practiceEnding } from '@product/hearts-shared/hearts-ending';
import {
  decodeHearts,
  encodeHearts,
} from '@product/hearts-shared/hearts-position';
import { trickResponses } from '@product/hearts-shared/hearts-responses';
import { heartsRules } from '@product/hearts-shared/hearts-rules';
import {
  type HeartsSide,
  seatOfSide,
  sideOfSeat,
} from '@product/hearts-shared/seating';
import {
  type GameLesson,
  type LessonStep,
  practiceBoard,
  turnLessonStep,
} from '@product/how-to-play-client/lesson';

const HeartsBoard = deferredComponent(
  () => import('./hearts-board'),
  'HeartsBoard'
);

function remaining(hand: readonly Card[], played: readonly Card[]) {
  return hand.filter((card) => !played.includes(card));
}

function practiceHand(side: HeartsSide, hand: readonly Card[]) {
  return practiceBoard(HeartsBoard, {
    side,
    hand(position) {
      const played = decodeHearts(position)?.plays ?? [];
      return remaining(hand, played).join('');
    },
  });
}

function points(value: number) {
  return plural(value, { one: '# point', other: '# points' });
}

type Response = ReturnType<typeof trickResponses>[number];

function feedback(chosen: Response, alternative: Response) {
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

function tactic(options: {
  readonly before: readonly string[];
  readonly side: HeartsSide;
  readonly cards: string;
  readonly goal: 'duck' | 'shed';
  readonly reply?: Card;
}): Pick<
  LessonStep,
  'Board' | 'initial' | 'play' | 'mistakePrompt' | 'reachedGoal'
> {
  const { before, side, cards, goal, reply } = options;
  const hand = present(parseCards(cards), 'the practice hand');
  const count = reply ? 2 : 1;
  function assess(position: string, action: string) {
    const game = decodeHearts(position);
    if (!game) return null;
    const held = remaining(hand, game.plays);
    const choices = trickResponses(game, seatOfSide(side), held);
    const chosen = choices.find((choice) => choice.card === action);
    const safe = choices.filter((choice) => !choice.ahead);
    const alternative = safe.sort((a, b) => b.penalty - a.penalty)[0];
    if (!chosen || !alternative) return null;
    const accepted =
      !chosen.ahead &&
      (goal === 'duck' || chosen.penalty === alternative.penalty);
    return { chosen, alternative, accepted };
  }

  return {
    Board: practiceHand(side, hand),
    initial: () => heartsRules.replay(before, before.length),
    play(position, action, index) {
      if (index >= count || !assess(position, action)?.accepted) return null;
      const after = heartsRules.play(position, action, '', [])?.position;
      if (!after) return null;
      return index === 0 && reply
        ? (heartsRules.play(after, reply, '', [])?.position ?? null)
        : after;
    },
    reachedGoal: (_, moves) => moves === count,
    mistakePrompt(action, position) {
      const result = assess(position, action);
      return result && !result.accepted
        ? feedback(result.chosen, result.alternative)
        : null;
    },
  };
}

const firstTen =
  '2CAC3C4C' +
  'KC5C6C7C' +
  'QC8C9CTC' +
  'JC2D3D4D' +
  'AD5D6D7D' +
  'KD8D9DTD' +
  'QDJD2S3S' +
  'AS4S5S6S' +
  'KS7S8S9S' +
  'QSTSJS2H';

function endingTactic(format: 'classic' | 'spot') {
  const spot = format === 'spot';
  const last = spot ? [46, 83, 0, 0] : [26, 0, 26, 26];
  const finish = spot ? 'AH3H4H7H9H5H6H8HTHJHQHKH' : 'AH3H4H5HTH6H7H8HKH9HQHJH';
  const ending = present(
    practiceEnding({
      phase: 'done',
      deal: 1,
      lead: 0,
      format,
      scores: last,
      last,
      plays: present(
        parseCards(firstTen + finish),
        'the complete example deal'
      ),
    }),
    'a legal ending with a unique lower score'
  );
  const initial = () => encodeHearts(ending.position);
  return {
    Board: practiceHand(sideOfSeat(ending.seat), ending.hand),
    initial,
    play(position: string, action: string, index: number) {
      if (index !== 0 || position !== initial() || action !== ending.best.card)
        return null;
      return heartsRules.play(position, action, '', [])?.position ?? null;
    },
    mistakePrompt(action: string, position: string) {
      if (position !== initial() || action !== ending.actual.card) return null;
      const cost = ending.actual.score;
      const better = ending.best.score;
      return spot
        ? t`The eight saves you now, but your king wins the last trick for ${cost} points. Play the king now for just ${better}.`
        : t`The eight lets West win both tricks and shoot the moon. You add ${cost} points. Take this trick with the jack for just ${better}.`;
    },
  };
}

function spotHint() {
  return t`You have no diamonds. Discard the ace of hearts for 14 points.`;
}

const south = present(parseCards('2C7CKC2D3D7D9D4SQSAS3H8HQH'), 'South');
const west = present(parseCards('4C6CAC4D5DJDKD2S8STS5H9HAH'), 'West');

const trickOne = ['pass:white', '2C', '4C', 'KC', 'AC'] as const;

export const heartsLesson: GameLesson = [
  turnLessonStep(heartsRules, practiceHand('white', south), {
    before: ['pass:white'],
    action: '2C',
    id: 'lead-the-trick',
    objective: () => t`Start a hand with the opening lead.`,
    title: () => t`Lead the trick`,
    explanation: () =>
      t`In Hearts, whoever holds the two of clubs always plays it to open the first trick. Points are bad in Hearts—your goal is to finish with the lowest score.`,
    prompt: () =>
      t`After the pass, the two of clubs leads the first trick. Play it from your hand.`,
    success: () =>
      t`Clubs led the trick. The next player must follow clubs if they have one.`,
  }),
  turnLessonStep(heartsRules, practiceHand('black', west), {
    before: ['pass:white', '2C'],
    action: '4C',
    id: 'follow-suit',
    objective: () => t`Choose a legal card when another player leads.`,
    title: () => t`Follow suit`,
    explanation: () =>
      t`You must play a card of the led suit whenever you have one, and the highest card of that suit wins the trick and leads next.`,
    prompt: () =>
      t`Try the next seat. Follow suit with your lowest club, the four of clubs.`,
    success: () =>
      t`The highest club takes this trick. In Hearts you try to avoid hearts and the queen of spades.`,
  }),
  {
    ...tactic({
      before: [...trickOne, 'KD'],
      side: 'white',
      cards: '2C7CJC3D9DAD4S7SJSKS3H8HJH',
      goal: 'duck',
    }),
    id: 'duck-under-a-high-card',
    objective: () => t`Let another player win the trick.`,
    title: () => t`Duck under a high card`,
    explanation: () =>
      t`When you follow suit below the winning card, you cannot win the trick. Two players still have a chance to add points.`,
    challenge: () =>
      t`East led the king of diamonds. Follow suit without taking the lead.`,
    prompt: () =>
      t`Both the three and the nine of diamonds stay under the king. Try either one.`,
    success: () =>
      t`You ducked the king. Playing the nine also lets you keep the three for a lower lead later.`,
  },
  {
    ...tactic({
      before: ['pass:white', '2C', 'AC', '4C', '5C', '3D', '2H', 'AD'],
      side: 'white',
      cards: '2C6C8CJCKC4S7SQSAS3H8HJHAH',
      goal: 'shed',
    }),
    id: 'dump-the-queen',
    objective: () => t`Discard the most points when you cannot follow suit.`,
    title: () => t`Dump the queen`,
    explanation: () =>
      t`In Classic Hearts each heart costs one point and the queen of spades costs 13. After the first trick, you may discard either if you have none of the suit led.`,
    challenge: () =>
      t`Classic Hearts. You play last and have no diamonds. Give East the most penalty points you can.`,
    prompt: () =>
      t`Only diamonds can win. Discard the queen of spades onto East’s ace.`,
    success: () =>
      t`East takes 14 points. The queen of spades adds 13 to the one point from the two of hearts.`,
  },
  {
    ...tactic({
      before: [...trickOne, '6D', 'KD', 'QH'],
      side: 'red',
      cards: '3C5C8CKC4D8DAD2S8STS3H7HJH',
      goal: 'duck',
    }),
    id: 'avoid-taking-hearts',
    objective: () => t`Follow suit without winning a trick that holds points.`,
    title: () => t`Avoid taking hearts`,
    explanation: () =>
      t`West discarded a heart. As the last player, you can tell exactly who will take that point. Only a diamond can beat South’s king.`,
    challenge: () => t`Follow diamonds and leave the penalty heart with South.`,
    prompt: () =>
      t`Both the four and the eight of diamonds stay below the king. Save the ace.`,
    success: () =>
      t`South takes one point for the queen of hearts. The ace of diamonds would have given you that point.`,
  },
  {
    ...tactic({
      before: [...trickOne, '6D', 'KD', 'QH', '4D', '9H', 'QS', '8H'],
      side: 'blue',
      cards: '3C6CTCAC2D6DJD3S7STS5HJHAH',
      goal: 'duck',
    }),
    id: 'duck-a-heart-lead',
    objective: () => t`Avoid the queen of spades after hearts break.`,
    title: () => t`Duck a heart lead`,
    explanation: () =>
      t`West’s earlier discard broke hearts, so South could lead one. The queen of spades adds 13 points but cannot win a heart trick.`,
    challenge: () =>
      t`Classic Hearts. You play last. Follow hearts without taking the queen of spades.`,
    prompt: () =>
      t`Play the five of hearts under South’s nine. The jack and ace would both win.`,
    success: () =>
      t`South takes 16 points. Three hearts cost one each and the queen of spades costs 13.`,
  },
  {
    ...tactic({
      before: ['pass:white:spot', '2C', 'AC', '4C', '5C', '3D', 'QS', 'AD'],
      side: 'white',
      cards: '2C6C8CJCKC4S7STSKS3H8HJHAH',
      goal: 'shed',
      reply: '9H',
    }),
    id: 'spot-hearts',
    title: () => t`Spot Hearts`,
    objective: () => t`Discard the most points, then duck the next lead.`,
    explanation: () =>
      t`In Spot Hearts, hearts score from 2 to 14 and the queen of spades scores 25. Taking all 129 points gives them to each opponent. The match ends at 500.`,
    challenge: () =>
      t`Spot Hearts. East’s ace of diamonds is taking the queen of spades. Add as many points as you can.`,
    prompt: spotHint,
    nextPrompt: (_, count, showHint) => {
      if (count === 0) return spotHint();
      return showHint
        ? t`East took 39 points and led the nine of hearts. Play the eight of hearts to shed eight points and stay below the nine.`
        : t`East took 39 points and led the nine of hearts. Shed the most points you can without taking the lead.`;
    },
    success: () =>
      t`East took 25 for the queen and 14 for the ace. Your eight stays under the nine and saves the three for later.`,
  },
  {
    ...endingTactic('classic'),
    id: 'stop-the-moon',
    title: () => t`Stop the moon`,
    objective: () => t`Keep West from taking all 26 points.`,
    explanation: () =>
      t`West has all 18 points taken so far. If West wins the last eight points too, every opponent scores 26 and West scores zero.`,
    challenge: () =>
      t`Classic · You play last on trick 12. West has K♥ left, North 9♥ and East Q♥. Which card stops West from shooting the moon?`,
    prompt: () =>
      t`West’s king will win the last trick. Beat the ten now with your jack of hearts.`,
    success: () =>
      t`Your jack takes four points. West wins the last four with the king and scores 22. You score 4 instead of 26.`,
  },
  {
    ...endingTactic('spot'),
    id: 'price-the-last-trick',
    title: () => t`Price the last trick`,
    objective: () => t`Choose the cheaper of two Spot tricks.`,
    explanation: () =>
      t`Hearts cost their rank in Spot. Everyone will have one card left after your play, so you can count both tricks exactly.`,
    challenge: () =>
      t`Spot · You play last on trick 12. West has 10♥ left, North J♥ and East Q♥. Which play costs you fewer points?`,
    prompt: () =>
      t`Play your king against the nine, five and six. Saving it for the ten, jack and queen costs more.`,
    success: () =>
      t`Your king takes 33 points now. Your eight loses the final 41 to East’s queen. Saving the king would have cost 46.`,
  },
];
