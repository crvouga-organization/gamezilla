import { present } from '@platform/assert-shared/present';
import { cardLabel, dealPoints } from './card-values';
import { type Card, isCard, parseCards } from './hearts-cards';
import {
  type HeartsPosition,
  type HeartsRulesConfig,
  initialHearts,
  positionRules,
} from './hearts-position';
import { moonShot, seatToPlay } from './hearts-tricks';
import {
  DEFAULT_HEARTS_RULES,
  encodeHeartsRules,
  parseHeartsRules,
  rulesEqual,
} from './hearts-variants';
import { canClaimRemainingTricks, legalCards } from './legal-play';
import {
  computeDealScores,
  lowestSeats,
  type MoonChoice,
  matchOver,
} from './scoring';
import {
  isHeartsSide,
  passDirection,
  type Seat,
  seatOfSide,
  sideOfSeat,
} from './seating';

export type HeartsAction =
  | {
      readonly kind: 'pass';
      readonly lead: Seat;
      readonly rules?: HeartsRulesConfig | undefined;
    }
  | {
      readonly kind: 'card';
      readonly card: Card;
      readonly rules?: HeartsRulesConfig | undefined;
      readonly next?: { readonly lead: Seat | null };
    }
  | {
      readonly kind: 'moon';
      readonly choice: MoonChoice;
      readonly next?: { readonly lead: Seat | null };
    };

const SIDE = '(white|black|red|blue)';
const TAG = '([a-z0-9.]+)';
const PASS = new RegExp(`^pass:${SIDE}(?::${TAG})?$`);
const CARD = new RegExp(
  `^([2-9TJQKA][CDSH])(?::${TAG})?(\\+deal(?::${SIDE})?)?$`
);
const MOON = new RegExp(`^moon:(add|sub)(\\+deal(?::${SIDE})?)?$`);

function leadOf(side: string | undefined): Seat | null {
  return side !== undefined && isHeartsSide(side) ? seatOfSide(side) : null;
}

function parseOptionalRules(
  tag: string | undefined
): HeartsRulesConfig | undefined | null {
  if (tag === undefined) return undefined;
  return parseHeartsRules(tag);
}

function passAction(match: RegExpExecArray): HeartsAction | null {
  const lead = leadOf(match[1]);
  if (lead === null) return null;
  const rules = parseOptionalRules(match[2]);
  if (rules === null) return null;
  return rules === undefined
    ? { kind: 'pass', lead }
    : { kind: 'pass', lead, rules };
}

function cardAction(match: RegExpExecArray): HeartsAction | null {
  const [, text = '', tag, deal, side] = match;
  if (!isCard(text)) return null;
  const rules = parseOptionalRules(tag);
  if (rules === null) return null;
  if (rules !== undefined && deal !== undefined) return null;
  const base =
    rules === undefined
      ? { kind: 'card' as const, card: text }
      : { kind: 'card' as const, card: text, rules };
  return deal === undefined ? base : { ...base, next: { lead: leadOf(side) } };
}

function moonAction(match: RegExpExecArray): HeartsAction | null {
  const [, choiceText = '', deal, side] = match;
  if (choiceText !== 'add' && choiceText !== 'sub') return null;
  const choice: MoonChoice = choiceText;
  const base = { kind: 'moon' as const, choice };
  return deal === undefined ? base : { ...base, next: { lead: leadOf(side) } };
}

function parseHeartsAction(text: string): HeartsAction | null {
  const pass = PASS.exec(text);
  if (pass !== null) return passAction(pass);
  const moon = MOON.exec(text);
  if (moon !== null) return moonAction(moon);
  const card = CARD.exec(text);
  return card === null ? null : cardAction(card);
}

function writeNextDeal(
  base: string,
  next: { readonly lead: Seat | null } | undefined
): string {
  if (next === undefined) return base;
  return next.lead === null
    ? `${base}+deal`
    : `${base}+deal:${sideOfSeat(next.lead)}`;
}

export function writeHeartsAction(action: HeartsAction): string {
  if (action.kind === 'pass') {
    const tag =
      action.rules === undefined ? '' : encodeHeartsRules(action.rules);
    return `pass:${sideOfSeat(action.lead)}${tag === '' ? '' : `:${tag}`}`;
  }
  if (action.kind === 'moon') {
    return writeNextDeal(`moon:${action.choice}`, action.next);
  }
  const tag = action.rules === undefined ? '' : encodeHeartsRules(action.rules);
  const card = tag === '' ? action.card : `${action.card}:${tag}`;
  return writeNextDeal(card, action.next);
}

export type HeartsStep = {
  readonly position: HeartsPosition;
  readonly label: string;
  readonly winners: readonly Seat[] | null;
};

function passed(
  position: HeartsPosition,
  action: Extract<HeartsAction, { kind: 'pass' }>
): HeartsStep | null {
  if (position.phase !== 'pass') return null;
  const rules = positionRules(position);
  const actionRules = action.rules ?? DEFAULT_HEARTS_RULES;
  if (rules.rotateLead && action.lead !== (position.deal - 1) % 4) return null;
  if (!rulesEqual(rules, actionRules)) return null;
  return {
    position: { ...position, phase: 'play', lead: action.lead },
    label: `Cards passed ${rules.passing === 'none' ? 'hold' : passDirection(position.deal)}`,
    winners: null,
  };
}

function settleDeal(
  position: HeartsPosition,
  next: { readonly lead: Seat | null } | undefined,
  choice?: MoonChoice
): HeartsPosition | null {
  const rules = positionRules(position);
  const added = computeDealScores(position, choice);
  const scores = position.scores.map(
    (score, seat) => score + present(added[seat], 'added[seat]')
  );
  if (matchOver(scores, rules))
    return next === undefined
      ? {
          ...position,
          phase: 'done',
          scores,
          lead: rules.format === 'single' ? position.lead : null,
          plays: rules.format === 'single' ? position.plays : [],
          last: added,
        }
      : null;
  const deal = position.deal + 1;
  const hold = rules.passing === 'none' || passDirection(deal) === 'hold';

  if (next === undefined || (next.lead !== null) !== hold) return null;
  if (!validRotation(rules, deal, next.lead)) return null;
  return {
    ...position,
    deal,
    phase: hold ? 'play' : 'pass',
    scores,
    lead: next.lead,
    plays: [],
    last: added,
  };
}

function cardRulesMatch(
  position: HeartsPosition,
  actionRules: HeartsRulesConfig | undefined
): boolean {
  const rules = positionRules(position);
  const needsTag =
    position.deal === 1 &&
    position.plays.length === 0 &&
    rules.passing === 'none';
  if (needsTag)
    return actionRules !== undefined && rulesEqual(rules, actionRules);
  return actionRules === undefined;
}

function finishPlayedDeal(
  complete: HeartsPosition,
  label: string,
  next: { readonly lead: Seat | null } | undefined
): HeartsStep | null {
  const rules = positionRules(complete);
  if (rules.moon === 'choice' && moonShot(complete) !== null)
    return next === undefined
      ? { position: { ...complete, phase: 'moon' }, label, winners: null }
      : null;
  const ended = settleDeal(complete, next);
  if (ended === null) return null;
  return {
    position: ended,
    label,
    winners: ended.phase === 'done' ? lowestSeats(ended.scores) : null,
  };
}

function played(
  position: HeartsPosition,
  action: Extract<HeartsAction, { kind: 'card' }>
): HeartsStep | null {
  if (
    position.phase !== 'play' ||
    seatToPlay(position) === null ||
    position.plays.includes(action.card) ||
    !cardRulesMatch(position, action.rules)
  )
    return null;
  if (
    position.plays.length === 0 &&
    !positionRules(position).rotateLead &&
    action.card !== '2C'
  )
    return null;
  const plays = [...position.plays, action.card];
  const label = cardLabel(action.card);
  if (plays.length < 52)
    return action.next === undefined
      ? { position: { ...position, plays }, label, winners: null }
      : null;
  return finishPlayedDeal({ ...position, plays }, label, action.next);
}

function claimedSequenceIsLegal(
  position: HeartsPosition,
  cards: readonly Card[]
): boolean {
  const assigned: Seat[] = [];
  for (let i = 0; i < cards.length; i += 1) {
    const sim: HeartsPosition = {
      ...position,
      plays: [...position.plays, ...cards.slice(0, i)],
    };
    const seat = seatToPlay(sim);
    if (seat === null) return false;
    assigned.push(seat);
  }
  for (let i = 0; i < cards.length; i += 1) {
    const sim: HeartsPosition = {
      ...position,
      plays: [...position.plays, ...cards.slice(0, i)],
    };
    const seat = present(assigned[i], 'seat for claimed card');
    const hand = cards.filter((_, j) => assigned[j] === seat && j >= i);
    const card = present(cards[i], 'claimed card');
    if (!legalCards(sim, seat, hand).includes(card)) return false;
  }
  return true;
}

function claimed(position: HeartsPosition, text: string): HeartsStep | null {
  const parts =
    /^claim:([2-9TJQKACDSH]+)(\+deal(?::(?:white|black|red|blue))?)?$/.exec(
      text
    );
  const cards = parseCards(parts?.[1] ?? '');
  const seat = seatToPlay(position);
  if (!cards || seat === null || cards.length + position.plays.length !== 52)
    return null;
  const mine = cards.filter((_, i) => i % 4 === 0);
  if (!canClaimRemainingTricks(position, seat, mine)) return null;
  const plays = [...position.plays, ...cards];
  if (new Set(plays).size !== 52) return null;
  if (!claimedSequenceIsLegal(position, cards)) return null;
  const final = parseHeartsAction(String(cards.at(-1)) + (parts?.[2] ?? ''));
  if (final?.kind !== 'card') return null;
  return finishPlayedDeal(
    { ...position, plays },
    'Claimed remaining tricks',
    final.next
  );
}
function choseMoon(
  position: HeartsPosition,
  action: Extract<HeartsAction, { kind: 'moon' }>
): HeartsStep | null {
  if (position.phase !== 'moon') return null;
  const shot = moonShot(position);
  if (shot === null) return null;
  const rules = positionRules(position);
  const swing = dealPoints(rules) * (shot.kind === 'sun' ? 2 : 1);
  const ended = settleDeal(position, action.next, action.choice);
  if (ended === null) return null;
  const feat = shot.kind === 'sun' ? 'Shot the sun' : 'Shot the moon';
  const effect =
    action.choice === 'add' ? `+${swing} opponents` : `−${swing} self`;
  return {
    position: ended,
    label: `${feat} (${effect})`,
    winners: ended.phase === 'done' ? lowestSeats(ended.scores) : null,
  };
}

export function stepHearts(
  position: HeartsPosition,
  text: string
): HeartsStep | null {
  if (text.startsWith('claim:')) return claimed(position, text);
  const action = parseHeartsAction(text);
  if (action === null) return null;
  if (action.kind === 'pass') return passed(position, action);
  if (action.kind === 'moon') return choseMoon(position, action);
  return played(position, action);
}

export function replayStart(actions: readonly string[]): HeartsPosition {
  const first = parseHeartsAction(actions[0] ?? '');
  if (first?.kind === 'pass' && first.rules !== undefined)
    return initialHearts(first.rules);
  if (
    first?.kind === 'card' &&
    first.rules !== undefined &&
    first.rules.passing === 'none'
  )
    return initialHearts(first.rules);
  return initialHearts();
}

export function replayHearts(actions: readonly string[]): HeartsStep[] {
  const steps: HeartsStep[] = [];
  let position = replayStart(actions);
  for (const action of actions) {
    const step = stepHearts(position, action);
    if (step === null) break;
    steps.push(step);
    position = step.position;
  }
  return steps;
}

function validRotation(
  rules: HeartsRulesConfig,
  deal: number,
  lead: Seat | null
) {
  return !rules.rotateLead || lead === null || lead === (deal - 1) % 4;
}
