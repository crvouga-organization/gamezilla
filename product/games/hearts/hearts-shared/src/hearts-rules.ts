import { present } from '@platform/assert-shared/present';
import type {
  CommitmentAcceptance,
  DealtHandsRules,
  GameCommitments,
  GameRules,
  GameSide,
  HandsResolution,
  PlayedPosition,
} from '@platform/turn-game-shared/game-rules';
import { plainWinner } from '@platform/turn-game-shared/game-winner';
import { TWO_OF_CLUBS } from './card-values';
import {
  replayHearts,
  replayStart,
  stepHearts,
  writeHeartsAction,
} from './hearts-actions';
import {
  type Card,
  DECK,
  isCard,
  parseCards,
  writeCards,
} from './hearts-cards';
import {
  dealFrom,
  type HeartsHidden,
  handsOf,
  readHidden,
  shuffleDeck,
  shufflerFrom,
  twoOfClubsSeat,
  writeHidden,
} from './hearts-hidden';
import { cardsPerPass } from './hearts-limits';
import {
  configureHearts,
  decodeHearts,
  encodeHearts,
  type HeartsPosition,
  INITIAL_HEARTS,
  initialHearts,
  positionRules,
} from './hearts-position';
import { moonShot, seatToPlay } from './hearts-tricks';
import { MATCHED_HEARTS_RULES } from './hearts-variants';
import { canClaimRemainingTricks, cardRefusal, legalCards } from './legal-play';
import { computeDealScores, type MoonChoice, matchOver } from './scoring';
import {
  HEARTS_SIDES,
  passDirection,
  passTarget,
  SEATS,
  type Seat,
  seatAfter,
  seatOfSide,
  sideOfSeat,
} from './seating';

const HEARTS_ID = 'hearts';
export const HEARTS_REASON = 'lowest score';

function assignTwoOfClubs(
  hands: Card[][],
  target: Seat,
  random: () => number
): void {
  const targetHand = present(hands[target], 'hands[target]');
  if (targetHand.includes(TWO_OF_CLUBS)) return;
  const holder = hands.findIndex((hand) => hand.includes(TWO_OF_CLUBS));
  if (holder < 0) return;
  const holderHand = present(hands[holder], 'hands[holder]');
  const clubAt = holderHand.indexOf(TWO_OF_CLUBS);
  const swapAt = Math.min(
    targetHand.length - 1,
    Math.floor(random() * targetHand.length)
  );
  const displaced = present(targetHand[swapAt], 'targetHand[swapAt]');
  targetHand[swapAt] = TWO_OF_CLUBS;
  holderHand[clubAt] = displaced;
}

function dealHearts(positionText: string, random: () => number): string {
  const hands = handsOf(shuffleDeck(random));
  const decoded = decodeHearts(positionText);
  if (
    decoded?.phase === 'play' &&
    decoded.lead !== null &&
    !positionRules(decoded).rotateLead
  )
    assignTwoOfClubs(hands, decoded.lead, random);
  const words = [0, 1, 2, 3].map(() =>
    Math.min(0xffffffff, Math.floor(random() * 0x100000000))
  );
  return writeHidden({ shuffler: shufflerFrom(words), hands });
}

const WRITTEN_HANDS = new WeakMap<HeartsHidden, (string | undefined)[]>();

function writtenHand(hidden: HeartsHidden, seat: Seat): string {
  const written = WRITTEN_HANDS.get(hidden) ?? [];
  WRITTEN_HANDS.set(hidden, written);
  const hand = written[seat] ?? writeCards(hidden.hands[seat] ?? []);
  written[seat] = hand;
  return hand;
}

function heartsHand(hidden: string, side: GameSide): string {
  const read = readHidden(hidden);
  return read === null ? '' : writtenHand(read, seatOfSide(side));
}

function scoresAfter(
  position: HeartsPosition,
  choice?: MoonChoice
): readonly number[] {
  const added = computeDealScores(position, choice);
  return position.scores.map(
    (score, seat) => score + present(added[seat], 'added[seat]')
  );
}

function dealsAgain(position: HeartsPosition, card: Card): boolean {
  if (position.plays.length !== 51) return false;
  const finished = { ...position, plays: [...position.plays, card] };
  const rules = positionRules(position);
  if (rules.moon === 'choice' && moonShot(finished) !== null) return false;
  return !matchOver(scoresAfter(finished), rules);
}

function withoutCard(
  hidden: HeartsHidden,
  seat: Seat,
  card: Card
): HeartsHidden {
  return {
    ...hidden,
    hands: hidden.hands.map((hand, at) =>
      at === seat ? hand.filter((held) => held !== card) : hand
    ),
  };
}

function resolveMoonChoice(
  position: HeartsPosition,
  proposal: string,
  hidden: HeartsHidden
): HandsResolution {
  if (proposal !== 'moon:add' && proposal !== 'moon:sub')
    return { refusal: 'choose how to score the moon' };
  const choice: MoonChoice = proposal === 'moon:add' ? 'add' : 'sub';
  const rules = positionRules(position);
  if (matchOver(scoresAfter(position, choice), rules))
    return { action: proposal, hidden: writeHidden(hidden) };
  const dealt = dealFrom(hidden.shuffler);
  const hold =
    rules.passing === 'none' || passDirection(position.deal + 1) === 'hold';
  return {
    action: writeHeartsAction({
      kind: 'moon',
      choice,
      next: {
        lead: hold
          ? rules.rotateLead
            ? seatAfter(0, position.deal)
            : twoOfClubsSeat(dealt)
          : null,
      },
    }),
    hidden: writeHidden(dealt),
  };
}

function resolveCardPlay(
  position: HeartsPosition,
  seat: Seat,
  proposal: string,
  hidden: HeartsHidden
): HandsResolution {
  if (!isCard(proposal)) return { refusal: 'not your card' };
  const refusal = cardRefusal(
    position,
    seat,
    present(hidden.hands[seat], 'hidden.hands[seat]'),
    proposal
  );
  if (refusal !== null) return { refusal };
  const after = withoutCard(hidden, seat, proposal);
  const rules = positionRules(position);
  if (
    position.deal === 1 &&
    position.plays.length === 0 &&
    rules.passing === 'none'
  )
    return {
      action: writeHeartsAction({ kind: 'card', card: proposal, rules }),
      hidden: writeHidden(after),
    };
  if (!dealsAgain(position, proposal))
    return { action: proposal, hidden: writeHidden(after) };
  const dealt = dealFrom(after.shuffler);
  const hold =
    rules.passing === 'none' || passDirection(position.deal + 1) === 'hold';
  return {
    action: writeHeartsAction({
      kind: 'card',
      card: proposal,
      next: {
        lead: hold
          ? rules.rotateLead
            ? seatAfter(0, position.deal)
            : twoOfClubsSeat(dealt)
          : null,
      },
    }),
    hidden: writeHidden(dealt),
  };
}

function resolveHeartsCard(
  text: string,
  proposal: string,
  hiddenText: string
): HandsResolution {
  const position = decodeHearts(text);
  const hidden = readHidden(hiddenText);
  const seat = position === null ? null : seatToPlay(position);
  if (position === null || hidden === null || seat === null)
    return { refusal: 'no card is played now' };
  if (position.phase === 'moon')
    return resolveMoonChoice(position, proposal, hidden);
  if (proposal === 'claim') return resolveClaim(position, seat, hidden);
  return resolveCardPlay(position, seat, proposal, hidden);
}

function resolveClaim(
  position: HeartsPosition,
  seat: Seat,
  hidden: HeartsHidden
): HandsResolution {
  const held = hidden.hands[seat] ?? [];
  if (!canClaimRemainingTricks(position, seat, held))
    return { refusal: 'no card is played now' };
  const hands = hidden.hands.map((hand) => [...hand]);
  const plays = [...position.plays];
  for (let index = plays.length; index < 52; index++) {
    const game = { ...position, plays: [...plays] };
    const player = present(seatToPlay(game), 'claim turn');
    const hand = present(hands[player], 'remaining hand');
    const card = legalCards(game, player, hand)[0];
    if (!card) return { refusal: 'not your card' };
    if (index === 51) {
      const result = resolveCardPlay(game, player, card, { ...hidden, hands });
      if ('refusal' in result) return result;
      return {
        ...result,
        action:
          'claim:' +
          plays.slice(position.plays.length).join('') +
          result.action,
      };
    }
    hand.splice(hand.indexOf(card), 1);
    plays.push(card);
  }
  return { refusal: 'no card is played now' };
}

const DEAL_HAND_SIZE = DECK.length / HEARTS_SIDES.length;

function somePasses(held: readonly Card[], count: number): readonly string[] {
  if (held.length !== DEAL_HAND_SIZE || held.length < count) return [];
  const passes = new Set<string>();
  for (let at = 0; at <= held.length - count; at += 1)
    passes.add(writeCards(held.slice(at, at + count)));
  passes.add(writeCards(held.slice(-count)));
  return [...passes];
}

function acceptPass(
  text: string,
  _side: GameSide,
  hand: string,
  commitment: string
): CommitmentAcceptance {
  const held = parseCards(hand);
  const cards = parseCards(commitment);
  const position = decodeHearts(text);
  if (position?.phase !== 'pass' || held?.length !== DEAL_HAND_SIZE)
    return { refusal: 'no passing now' };
  const count = cardsPerPass(positionRules(position));
  if (cards === null || cards.length !== count)
    return {
      refusal: count === 3 ? 'pass three different cards' : 'wrong pass count',
    };
  if (!cards.every((card) => held.includes(card)))
    return { refusal: 'not your card' };
  return { commitment: writeCards(cards) };
}

function resolvePasses(
  text: string,
  commitments: GameCommitments,
  hiddenText: string
): { readonly action: string; readonly hidden: string } {
  const position = decodeHearts(text);
  const hidden = readHidden(hiddenText);
  if (position?.phase !== 'pass' || hidden === null)
    throw new Error('passing needs a Hearts position and its hands');
  const rules = positionRules(position);
  if (hidden.hands.some((hand) => hand.length !== DEAL_HAND_SIZE))
    throw new Error('passing requires thirteen cards per hand');
  const given = HEARTS_SIDES.map((side, seat) => {
    const cards = parseCards(commitments[side] ?? '');
    if (cards === null || cards.length !== cardsPerPass(rules))
      throw new Error(`${side} has no pass to resolve`);
    const hand = present(hidden.hands[seat], 'the hand making the pass');
    if (!cards.every((card) => hand.includes(card)))
      throw new Error(`${side} cannot pass cards outside its hand`);
    return cards;
  });
  const hands = hidden.hands.map((hand, seat) =>
    hand.filter((card) => !present(given[seat], 'given[seat]').includes(card))
  );
  for (const seat of SEATS)
    present(
      hands[passTarget(seat, position.deal, rules)],
      'the hand a pass reaches'
    ).push(...present(given[seat], 'the cards a seat passes'));
  const after = {
    ...hidden,
    hands: hands.map((hand) => DECK.filter((card) => hand.includes(card))),
  };
  return {
    action: writeHeartsAction({
      kind: 'pass',
      lead: rules.rotateLead
        ? seatAfter(0, position.deal - 1)
        : twoOfClubsSeat(after),
      rules,
    }),
    hidden: writeHidden(after),
  };
}

export const heartsHands: DealtHandsRules = {
  deal: dealHearts,
  hand: heartsHand,
  resolve: resolveHeartsCard,
  proposals: (text, hand) => {
    const position = decodeHearts(text);
    if (position === null) return [];
    if (position.phase === 'moon') return ['moon:add', 'moon:sub'];
    const held = parseCards(hand);
    if (held === null) return [];
    if (position.phase === 'pass')
      return somePasses(held, cardsPerPass(positionRules(position)));
    const seat = seatToPlay(position);
    return seat === null ? [] : legalCards(position, seat, held);
  },
  commit: {
    sides: (text) => (decodeHearts(text)?.phase === 'pass' ? HEARTS_SIDES : []),
    accept: acceptPass,
    resolve: resolvePasses,
  },
};

function endingReason(position: HeartsPosition): string {
  const { format, target } = positionRules(position);
  if (target !== undefined) return 'target score';
  if (format === 'single') return 'single deal';
  if (format === 'spot') return 'spot score';
  if (format === 'quick') return 'quick score';
  return HEARTS_REASON;
}

function playedPosition(
  step: NonNullable<ReturnType<typeof stepHearts>>,
  history: string
): PlayedPosition {
  const seat = seatToPlay(step.position);
  return {
    position: encodeHearts(step.position),
    history,
    turn: seat === null ? 'white' : sideOfSeat(seat),
    label: step.label,
    winner:
      step.winners === null
        ? null
        : plainWinner(step.winners.map(sideOfSeat), HEARTS_SIDES),
    reason: step.winners === null ? null : endingReason(step.position),
  };
}

function recordedActions(history: string): readonly string[] {
  return history === '' ? [] : history.split(' ');
}

export const heartsRules: GameRules = {
  id: HEARTS_ID,
  sides: HEARTS_SIDES,
  turnOrder: 'rules',
  hands: heartsHands,
  configuration: {
    apply: configureHearts,
    restart: (text) => {
      const decoded = decodeHearts(text);
      return encodeHearts(
        decoded === null
          ? INITIAL_HEARTS
          : initialHearts(positionRules(decoded))
      );
    },
  },
  recognizes: (position) => decodeHearts(position) !== null,
  initial: () => encodeHearts(INITIAL_HEARTS),
  matchedInitial: () => encodeHearts(initialHearts(MATCHED_HEARTS_RULES)),
  play(text, action, history) {
    const position = decodeHearts(text);
    if (position === null || position.phase === 'done') return null;
    const step = stepHearts(position, action);
    if (step === null) return null;
    return playedPosition(
      step,
      history === '' ? action : `${history} ${action}`
    );
  },
  replay: (actions, ply) => {
    if (!Number.isInteger(ply) || ply < 0 || ply > actions.length)
      throw new Error('Invalid Hearts replay position');
    const accepted = actions.slice(0, ply);
    const steps = replayHearts(accepted);
    if (steps.length !== accepted.length)
      throw new Error(`hearts: ${accepted[steps.length]} is not a move here`);
    return encodeHearts(steps.at(-1)?.position ?? replayStart(actions));
  },
  legal: (text) => {
    const position = decodeHearts(text);
    if (position?.phase === 'moon') return ['moon:add', 'moon:sub'];
    if (position?.phase !== 'play') return [];
    return DECK.filter((card) => !position.plays.includes(card));
  },
  canWin: (text) => decodeHearts(text)?.phase !== 'done',
  moves: (_position, history, actions) => {
    const recorded = actions.length > 0 ? actions : recordedActions(history);
    let before = replayStart(recorded);
    return replayHearts(recorded).map((step, index) => {
      const seat = seatToPlay(before);
      const move = {
        action: present(recorded[index], 'recorded action'),
        ...(seat === null ? {} : { side: sideOfSeat(seat) }),
        label: step.label,
        before: encodeHearts(before),
        after: encodeHearts(step.position),
      };
      before = step.position;
      return move;
    });
  },
};
