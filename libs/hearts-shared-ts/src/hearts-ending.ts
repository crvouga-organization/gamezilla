import { present } from '@pkgs/assert-root-shared-ts/present';
import { DECK, dealPoints, distinctCards, sortCards } from './hearts-cards';
import {
  type HeartsPosition,
  SEATS,
  type Seat,
  seatAfter,
  seatAt,
} from './hearts-position';
import { trickResponses } from './hearts-responses';
import {
  dealScores,
  legalCards,
  seatsOfPlays,
  takenPoints,
  trickPoints,
  trickWinner,
} from './hearts-tricks';

function legalRecord(deal: HeartsPosition, seats: readonly Seat[]) {
  return deal.plays.every((card, index) => {
    const seat = seats[index];
    if (seat === undefined) return false;
    const before = {
      ...deal,
      phase: 'play' as const,
      plays: deal.plays.slice(0, index),
    };
    const held = deal.plays.filter((_, i) => i >= index && seats[i] === seat);
    return legalCards(before, seat, held).includes(card);
  });
}

const decisionIndex = DECK.length - 5;

function verifiedDecision(deal: HeartsPosition) {
  if (
    deal.phase !== 'done' ||
    deal.lead === null ||
    deal.plays.length !== DECK.length ||
    !distinctCards(deal.plays) ||
    !deal.last
  )
    return null;
  const seats = seatsOfPlays(deal);
  const seat = seats[decisionIndex];
  if (seat === undefined || !legalRecord(deal, seats)) return null;

  const position: HeartsPosition = {
    ...deal,
    phase: 'play',
    plays: deal.plays.slice(0, decisionIndex),
    scores: deal.scores.map((score, i) => score - (deal.last?.[i] ?? 0)),
    last: null,
  };
  const remaining = (player: Seat) =>
    deal.plays.filter((_, i) => i >= decisionIndex && seats[i] === player);
  const hand = sortCards(remaining(seat));
  const responses = trickResponses(position, seat, hand);
  if (responses.length !== 2) return null;

  return { position, seat, remaining, hand, responses };
}

export function practiceEnding(deal: HeartsPosition) {
  const decision = verifiedDecision(deal);
  if (!decision) return null;
  const { position, seat, remaining, hand, responses } = decision;
  const choices = responses.map(({ card, points }) => {
    const winner = trickWinner({
      leader: seatAfter(seat, 1),
      cards: [...position.plays.slice(-3), card],
    });
    const lastCards = SEATS.map((offset) => {
      const player = seatAfter(winner, offset);
      return present(
        remaining(player).find((other) => other !== card),
        'the last card for each seat'
      );
    });
    const taken = takenPoints({
      ...deal,
      plays: [...position.plays, card, ...lastCards],
    });
    const scores = dealScores(taken, deal.format);
    return {
      card,
      points,
      winner,
      lastCards,
      lastPoints: trickPoints(lastCards, deal.format),
      lastWinner: trickWinner({ leader: winner, cards: lastCards }),
      shooter: seatAt(taken.indexOf(dealPoints(deal.format))),
      scores,
      score: present(scores[seat], 'the deciding seat’s deal score'),
    };
  });
  const actual = choices.find(
    (choice) => choice.card === deal.plays[decisionIndex]
  );
  if (!actual || actual.scores.some((score, i) => score !== deal.last?.[i]))
    return null;
  const [first, second] = choices;
  if (!first || !second || first.score === second.score) return null;
  const others = SEATS.filter((player) => player !== seat).map((player) => ({
    seat: player,
    card: present(remaining(player)[0], 'a revealed final card'),
  }));
  return {
    position,
    seat,
    hand,
    others,
    actual,
    choices,
    best: first.score < second.score ? first : second,
  };
}

export type PracticeEnding = NonNullable<ReturnType<typeof practiceEnding>>;
