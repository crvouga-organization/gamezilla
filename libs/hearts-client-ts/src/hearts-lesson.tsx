import { type Card, parseCards } from '@libs/hearts-shared-ts/hearts-cards';
import {
  decodeHearts,
  type HeartsSide,
} from '@libs/hearts-shared-ts/hearts-position';
import { heartsRules } from '@libs/hearts-shared-ts/hearts-rules';
import {
  type GameLesson,
  practiceBoard,
  turnLessonStep,
} from '@libs/how-to-play-client-ts/lesson';
import { t } from '@lingui/core/macro';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { deferredComponent } from '@pkgs/async-root-client-ts/deferred-component';
import { practiceTactic } from './hearts-tactics';

const HeartsBoard = deferredComponent(
  () => import('./hearts-board'),
  'HeartsBoard'
);

function practiceHand(side: HeartsSide, hand: readonly Card[]) {
  return practiceBoard(HeartsBoard, {
    side,
    hand(position) {
      const played = decodeHearts(position)?.plays ?? [];
      return hand.filter((card) => !played.includes(card)).join('');
    },
  });
}

function tactic(options: {
  readonly before: readonly string[];
  readonly side: HeartsSide;
  readonly cards: string;
  readonly goal: 'duck' | 'shed';
  readonly reply?: Card;
}) {
  const { before, side, cards } = options;
  const hand = present(parseCards(cards), 'the practice hand');
  return {
    Board: practiceHand(side, hand),
    initial: () => heartsRules.replay(before, before.length),
    ...practiceTactic({ ...options, hand }),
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
];
