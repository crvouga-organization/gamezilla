import { present } from '@pkgs/assert-root-shared-ts/present';
import { DECK, distinctCards, sortCards } from './hearts-cards';
import {
  type HeartsPosition,
  positionRules,
  SEATS,
  type Seat,
  seatAfter,
} from './hearts-position';
import { trickResponses } from './hearts-responses';
import {
  computeDealScores,
  legalCards,
  moonShot,
  seatsOfPlays,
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
  const rules = positionRules(deal);
  const choices = responses.map(({ card, points, winner }) => {
    const lastCards = SEATS.map((offset) => {
      const player = seatAfter(winner, offset);
      return present(
        remaining(player).find((other) => other !== card),
        'the last card for each seat'
      );
    });
    const result = {
      ...deal,
      plays: [...position.plays, card, ...lastCards],
    };
    const shot = moonShot(result);
    // A hypothetical shooter has no recorded scoring decision.
    const needsChoice = shot && rules.moon === 'choice';
    if (needsChoice && card !== deal.plays[decisionIndex]) return null;
    const subtract = needsChoice && deal.last?.every((score) => score <= 0);
    const scores = computeDealScores(result, subtract ? 'sub' : undefined);
    return {
      card,
      points,
      winner,
      lastCards,
      lastPoints: trickPoints(lastCards, rules),
      lastWinner: trickWinner({ leader: winner, cards: lastCards }),
      shooter: shot?.shooter,
      sweep: shot?.kind,
      scores,
      score: present(scores[seat], 'the deciding seat’s deal score'),
    };
  });
  const [first, second] = choices;
  if (!first || !second || first.score === second.score) return null;
  const actual = [first, second].find(
    (choice) => choice.card === deal.plays[decisionIndex]
  );
  if (!actual || actual.scores.some((score, i) => score !== deal.last?.[i]))
    return null;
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
    choices: [first, second],
    best: first.score < second.score ? first : second,
  };
}

export type PracticeEnding = NonNullable<ReturnType<typeof practiceEnding>>;
