import { present } from '@pkgs/assert-root-shared-ts/present';
import type { GameSide } from '@pkgs/turn-game-shared-ts/game-rules';
import { type Card, distinctCards, parseCards } from './hearts-cards';
import { limitReached, playsOnTied } from './hearts-limits';
import { RememberedReads } from './hearts-read-cache';
import {
  applyHeartsChoice,
  canScoreNegative,
  DEFAULT_HEARTS_RULES,
  encodeHeartsRules,
  type HeartsFormat,
  type HeartsRulesConfig,
  parseHeartsRules,
  rulesEqual,
  targetScore,
} from './hearts-variants';

export { type HeartsFormat, type HeartsRulesConfig, targetScore };

export const HEARTS_SIDES = ['white', 'black', 'red', 'blue'] as const;
export type HeartsSide = (typeof HEARTS_SIDES)[number];
export type Seat = 0 | 1 | 2 | 3;
export const SEATS: readonly Seat[] = [0, 1, 2, 3];

type HeartsPhase = 'pass' | 'play' | 'moon' | 'done';

export type HeartsPosition = {
  readonly format?: HeartsFormat | undefined;
  readonly rules?: HeartsRulesConfig | undefined;
  readonly deal: number;
  readonly phase: HeartsPhase;
  readonly scores: readonly number[];
  readonly lead: Seat | null;
  readonly plays: readonly Card[];
  readonly last: readonly number[] | null;
};

const PREFIX = 'hearts';
const NON_NEGATIVE_SCORE = /^(0|[1-9][0-9]{0,3})$/;
const SIGNED_SCORE = /^(0|-?[1-9][0-9]{0,3})$/;
const DEAL = /^[1-9][0-9]*$/;
const PHASES: readonly HeartsPhase[] = ['pass', 'play', 'moon', 'done'];

export function positionRules(
  position: Pick<HeartsPosition, 'format' | 'rules'>
): HeartsRulesConfig {
  if (position.rules !== undefined) return position.rules;
  if (position.format !== undefined && position.format !== 'classic')
    return { ...DEFAULT_HEARTS_RULES, format: position.format };
  return DEFAULT_HEARTS_RULES;
}

export function seatAt(index: number): Seat | undefined {
  return SEATS[index];
}

export function isHeartsSide(text: string): text is HeartsSide {
  return HEARTS_SIDES.some((side) => side === text);
}

export function sideOfSeat(seat: Seat): HeartsSide {
  return HEARTS_SIDES[seat];
}

export function seatOfSide(side: GameSide): Seat {
  return present(seatAt(HEARTS_SIDES.indexOf(side)), `the seat of ${side}`);
}

export function seatAfter(seat: Seat, steps: number): Seat {
  return present(
    seatAt((((seat + steps) % 4) + 4) % 4),
    'the seat after a seat'
  );
}

function parseScores(text: string, allowNegative: boolean): number[] | null {
  const pattern = allowNegative ? SIGNED_SCORE : NON_NEGATIVE_SCORE;
  const parts = text.split(',');
  if (parts.length !== 4 || !parts.every((part) => pattern.test(part)))
    return null;
  return parts.map(Number);
}

function parseLead(text: string): Seat | null | undefined {
  if (text === '-') return null;
  return /^[0-3]$/.test(text) ? seatAt(Number(text)) : undefined;
}

function inPlay(position: HeartsPosition): boolean {
  return (
    position.lead !== null &&
    position.plays.length < 52 &&
    (position.plays.length === 0 ||
      positionRules(position).rotateLead === true ||
      position.plays[0] === '2C')
  );
}

function inMoonChoice(position: HeartsPosition): boolean {
  const rules = positionRules(position);
  return (
    rules.moon === 'choice' &&
    position.lead !== null &&
    position.plays.length === 52 &&
    (positionRules(position).rotateLead === true || position.plays[0] === '2C')
  );
}

function validSingleScores(
  scores: readonly number[],
  rules: HeartsRulesConfig
): boolean {
  if (canScoreNegative(rules)) return true;
  const sum = scores.reduce((a, b) => a + b, 0);
  if (sum === 26) return true;
  if (sum === 78) return scores.every((score) => score === 0 || score === 26);
  return (
    rules.shootTheSun &&
    sum === 156 &&
    scores.every((score) => score === 0 || score === 52)
  );
}

function completeSingle(position: HeartsPosition): boolean {
  const rules = positionRules(position);
  return (
    validSingleScores(position.scores, rules) &&
    position.lead !== null &&
    position.plays.length === 52 &&
    (positionRules(position).rotateLead === true ||
      position.plays[0] === '2C') &&
    position.last !== null &&
    position.scores.every((score, i) => score === position.last?.[i])
  );
}

function validSingle(position: HeartsPosition): boolean {
  const rules = positionRules(position);
  if (position.deal !== 1) return false;
  if (position.phase === 'done') return completeSingle(position);
  if (position.scores.some((score) => score !== 0) || position.last !== null)
    return false;
  if (position.phase === 'moon') return inMoonChoice(position);
  if (position.phase === 'play') return inPlay(position);
  return (
    rules.passing !== 'none' &&
    position.lead === null &&
    position.plays.length === 0
  );
}

function consistentPhase(
  position: HeartsPosition,
  rules: HeartsRulesConfig
): boolean {
  if (position.phase === 'moon') return inMoonChoice(position);
  if (position.phase === 'play') return inPlay(position);
  const idle = position.lead === null && position.plays.length === 0;
  return position.phase === 'pass'
    ? idle && rules.passing !== 'none' && (position.deal - 1) % 4 !== 3
    : idle;
}

function consistent(position: HeartsPosition): boolean {
  const rules = positionRules(position);
  if (position.deal < 1 || position.deal > 9999) return false;
  if (rules.format === 'single') return validSingle(position);
  const reached = limitReached(position.scores, rules);
  const done = position.phase === 'done';
  const possible = done
    ? reached
    : !reached || playsOnTied(position.scores, rules);
  return possible && consistentPhase(position, rules);
}

function fieldsOf(text: string): readonly string[] | null {
  const parts = text.split(':');
  if (parts[0] !== PREFIX) return null;
  if (parts.length === 7) return parts;
  return parts.length === 8 && parseHeartsRules(parts[7] ?? '') !== null
    ? parts
    : null;
}

function phaseNamed(text: string): HeartsPhase | undefined {
  return PHASES.find((phase) => phase === text);
}

function rulesFields(
  rules: HeartsRulesConfig
): Pick<HeartsPosition, 'format' | 'rules'> {
  if (rulesEqual(rules, DEFAULT_HEARTS_RULES)) return {};
  return rules.format === 'classic'
    ? { rules }
    : { format: rules.format, rules };
}

function parseLastScores(
  text: string,
  allowNegative: boolean
): number[] | null | undefined {
  return text === '-' ? null : (parseScores(text, allowNegative) ?? undefined);
}

function positionFrom(parts: readonly string[]): HeartsPosition | null {
  const [
    ,
    deal = '',
    phaseText = '',
    scores = '',
    lead = '',
    plays = '',
    last = '',
    tag,
  ] = parts;

  const rules =
    tag === undefined ? DEFAULT_HEARTS_RULES : parseHeartsRules(tag);
  if (rules === null || !DEAL.test(deal)) return null;
  const allowNegative = canScoreNegative(rules);
  const phase = phaseNamed(phaseText);
  const cumulative = parseScores(scores, allowNegative);
  const leader = parseLead(lead);
  const played = parseCards(plays);
  const previous = parseLastScores(last, allowNegative);
  if (
    phase === undefined ||
    cumulative === null ||
    leader === undefined ||
    played === null ||
    previous === undefined
  )
    return null;
  const position: HeartsPosition = {
    ...rulesFields(rules),
    deal: Number(deal),
    phase,
    scores: cumulative,
    lead: leader,
    plays: played,
    last: previous,
  };
  return consistent(position) ? position : null;
}

const READS = new RememberedReads((text) => {
  const parts = fieldsOf(text);
  return parts === null ? null : positionFrom(parts);
});

export function decodeHearts(text: string): HeartsPosition | null {
  return READS.read(text);
}

function writableScores(
  scores: readonly number[],
  allowNegative: boolean
): boolean {
  const min = allowNegative ? -9999 : 0;
  return (
    scores.length === 4 &&
    scores.every(
      (score) => Number.isInteger(score) && score >= min && score < 1e4
    )
  );
}

function readsBack(position: HeartsPosition): boolean {
  const rules = positionRules(position);
  const allowNegative = canScoreNegative(rules);
  return (
    PHASES.includes(position.phase) &&
    Number.isInteger(position.deal) &&
    writableScores(position.scores, allowNegative) &&
    (position.last === null || writableScores(position.last, allowNegative)) &&
    distinctCards(position.plays) &&
    consistent(position)
  );
}

export function encodeHearts(position: HeartsPosition): string {
  const rules = positionRules(position);
  const tag = encodeHeartsRules(rules);
  const text = [
    PREFIX,
    String(position.deal),
    position.phase,
    position.scores.join(','),
    position.lead === null ? '-' : String(position.lead),
    position.plays.join(''),
    position.last === null ? '-' : position.last.join(','),
    ...(tag === '' ? [] : [tag]),
  ].join(':');
  if (readsBack(position))
    READS.remember(text, {
      ...rulesFields(rules),
      deal: position.deal,
      phase: position.phase,
      scores: [...position.scores],
      lead: position.lead,
      plays: [...position.plays],
      last: position.last === null ? null : [...position.last],
    });
  return text;
}

export const INITIAL_HEARTS: HeartsPosition = {
  deal: 1,
  phase: 'pass',
  scores: [0, 0, 0, 0],
  lead: null,
  plays: [],
  last: null,
};

export type PassDirection = 'left' | 'right' | 'across' | 'hold';
const DIRECTIONS: readonly PassDirection[] = [
  'left',
  'right',
  'across',
  'hold',
];

export function passDirection(deal: number): PassDirection {
  return present(DIRECTIONS[(deal - 1) % 4], 'DIRECTIONS[(deal - 1) % 4]');
}

export function passTarget(
  seat: Seat,
  deal: number,
  rules?: HeartsRulesConfig
): Seat {
  const direction = rules?.passing === 'none' ? 'hold' : passDirection(deal);
  return seatAfter(
    seat,
    direction === 'left'
      ? 1
      : direction === 'right'
        ? 3
        : direction === 'across'
          ? 2
          : 0
  );
}

export function initialHearts(
  rulesOrFormat: HeartsFormat | HeartsRulesConfig = 'classic'
): HeartsPosition {
  const rules =
    typeof rulesOrFormat === 'string'
      ? { ...DEFAULT_HEARTS_RULES, format: rulesOrFormat }
      : rulesOrFormat;
  if (rulesEqual(rules, DEFAULT_HEARTS_RULES)) return INITIAL_HEARTS;
  return {
    ...INITIAL_HEARTS,
    ...rulesFields(rules),
    ...(rules.passing === 'none' ? { phase: 'play' as const, lead: 0 } : {}),
  };
}

export function configureHearts(text: string, choice: string): string | null {
  const position = decodeHearts(text);
  if (position === null) return null;
  const current = positionRules(position);
  if (text !== encodeHearts(initialHearts(current))) return null;
  const next = applyHeartsChoice(current, choice);
  return next === null ? null : encodeHearts(initialHearts(next));
}
