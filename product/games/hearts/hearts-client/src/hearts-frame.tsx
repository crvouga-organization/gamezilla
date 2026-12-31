import { t } from '@lingui/core/macro';
import { deferredComponent } from '@platform/async-client/deferred-component';
import {
  boardOnly,
  fixedPlayers,
  type GameFrame,
  standingsByScore,
} from '@platform/turn-game-shared/game-frame';
import { GAME_SIDES } from '@platform/turn-game-shared/game-rules';
import { cardTablePlayfield } from '@product/hearts-board-client/playfield';
import { cardsPerPass, scoreLimit } from '@product/hearts-shared/hearts-limits';
import {
  decodeHearts,
  positionRules,
} from '@product/hearts-shared/hearts-position';
import { passDirection, seatOfSide } from '@product/hearts-shared/seating';
import type { JSX } from '@solidjs/web';
import { passHeading } from './hearts-copy';
import { tableCenter } from './hearts-table-view';

const HeartsBoard = deferredComponent(
  () => import('./hearts-board'),
  'HeartsBoard'
);

const formats = [
  { value: 'classic', label: () => t`Classic · 100` },
  { value: 'quick', label: () => t`Quick · 50` },
  { value: 'single', label: () => t`One deal` },
  { value: 'spot', label: () => t`Spot · 500` },
] as const;

export function heartsHistoryVariant(position: string) {
  const format = rulesOf(position)?.format ?? 'classic';
  return (
    formats.find((choice) => choice.value === format) ?? formats[0]
  ).label();
}

function rulesOf(position: string) {
  const decoded = decodeHearts(position);
  return decoded === null ? null : positionRules(decoded);
}

function baseTarget(format: string): string {
  const labels: Readonly<Record<string, () => string>> = {
    single: () => t`One deal · Lowest score wins`,
    spot: () => t`Spot · Hearts 2–14 · Queen of spades 25 · Play to 500`,
    quick: () => t`Quick · Play to 50`,
  };
  const specific = labels[format];
  return specific ? specific() : t`Classic · Play to 100`;
}

function extraRuleLabels(
  rules: NonNullable<ReturnType<typeof rulesOf>>
): string[] {
  const moonLabel: Readonly<Record<string, () => string>> = {
    sub: () => t`Moon · Subtract from self`,
    choice: () => t`Moon choice`,
  };
  const breakingLabel: Readonly<Record<string, () => string>> = {
    qbreaks: () => t`Q♠ breaks hearts`,
    t1points: () => t`Trick 1 points`,
    open: () => t`Q♠ breaks · Trick 1 points`,
  };
  const extras: string[] = [];
  if (rules.jackOfDiamonds) extras.push(t`Jack of diamonds −10`);
  if (rules.rotateLead) extras.push(t`Rotating lead`);
  const moon = moonLabel[rules.moon];
  if (moon) extras.push(moon());
  if (rules.shootTheSun) extras.push(t`Shoot the sun`);
  if (rules.passing === 'none') extras.push(t`No passing`);
  const breaking = breakingLabel[rules.breaking];
  if (breaking) extras.push(breaking());
  return extras;
}

function customTarget(target: number, format: string) {
  return format === 'spot' ? t`Spot · Play to ${target}` : t`Play to ${target}`;
}

function targetSummary(text: string): string {
  const rules = rulesOf(text);
  const base = rules?.target
    ? customTarget(rules.target, rules.format)
    : baseTarget(rules?.format ?? 'classic');
  if (rules === null) return base;
  const extras = extraRuleLabels(rules);
  const count = cardsPerPass(rules);
  if (rules.passing !== 'none' && count !== 3)
    extras.push(count === 1 ? t`Pass one card` : t`Pass ${count} cards`);
  return extras.length === 0 ? base : `${base} · ${extras.join(' · ')}`;
}

export const heartsFrame: GameFrame<JSX.Element> = {
  drawOffers: false,
  playfield: cardTablePlayfield(),
  players: fixedPlayers(4),
  presets: [
    { id: 'classic', label: () => t`Classic · 100` },
    {
      id: 'quick',
      label: () => t`Quick · 50`,
      option: { group: 'format', value: 'quick' },
    },
    {
      id: 'single',
      label: () => t`One deal`,
      option: { group: 'format', value: 'single' },
    },
  ],
  options: [
    {
      kind: 'choice',
      id: 'format',
      label: () => t`Table rules`,
      default: 'classic',
      options: formats,
      read: (position) => rulesOf(position)?.format ?? 'classic',
      encode: (value) => value,
    },
    {
      kind: 'choice',
      id: 'jack',
      label: () => t`Jack of diamonds`,
      default: 'off',
      options: [
        { value: 'off', label: () => t`Off` },
        { value: 'on', label: () => t`Omnibus · −10` },
      ],
      read: (position) => (rulesOf(position)?.jackOfDiamonds ? 'on' : 'off'),
      encode: (value) => `jd:${value}`,
    },
    {
      kind: 'choice',
      id: 'moon',
      label: () => t`Shoot the moon`,
      default: 'add',
      options: [
        { value: 'add', label: () => t`Add to opponents` },
        { value: 'sub', label: () => t`Subtract from self` },
        { value: 'choice', label: () => t`Shooter’s choice` },
      ],
      read: (position) => rulesOf(position)?.moon ?? 'add',
      encode: (value) => `moon:${value}`,
    },
    {
      kind: 'choice',
      id: 'sun',
      label: () => t`Shoot the sun`,
      default: 'off',
      options: [
        { value: 'off', label: () => t`Off` },
        { value: 'on', label: () => t`All 13 tricks · Double` },
      ],
      read: (position) => (rulesOf(position)?.shootTheSun ? 'on' : 'off'),
      encode: (value) => `sun:${value}`,
    },
    {
      kind: 'choice',
      id: 'passing',
      label: () => t`Passing`,
      default: 'cycle',
      options: [
        { value: 'cycle', label: () => t`Classic cycle` },
        { value: 'none', label: () => t`No passing` },
      ],
      read: (position) => rulesOf(position)?.passing ?? 'cycle',
      encode: (value) => `pass:${value}`,
    },
    {
      kind: 'choice',
      id: 'breaking',
      label: () => t`Breaking & trick 1`,
      default: 'standard',
      options: [
        { value: 'standard', label: () => t`Standard` },
        { value: 'qbreaks', label: () => t`Q♠ breaks hearts` },
        { value: 't1points', label: () => t`Points on trick 1` },
        { value: 'open', label: () => t`Both` },
      ],
      read: (position) => rulesOf(position)?.breaking ?? 'standard',
      encode: (value) => `rules:${value}`,
    },
    {
      kind: 'choice',
      id: 'lead',
      label: () => t`Opening lead`,
      default: 'clubs',
      options: [
        { value: 'clubs', label: () => t`Two of clubs` },
        { value: 'rotate', label: () => t`Rotate each deal` },
      ],
      read: (position) => (rulesOf(position)?.rotateLead ? 'rotate' : 'clubs'),
      encode: (value) => 'lead:' + value,
    },
    {
      kind: 'count',
      id: 'target',
      label: () => t`Target score (except one deal)`,
      min: 1,
      max: 999,
      default: 100,
      read: (text) => {
        const r = rulesOf(text);
        return r ? scoreLimit(r) : 100;
      },
      encode: (n) => 'g' + String(n),
    },
    {
      kind: 'count',
      id: 'pass-count',
      label: () => t`Cards per pass`,
      min: 1,
      max: 4,
      default: 3,
      read: (text) => {
        const r = rulesOf(text);
        return r ? cardsPerPass(r) : 3;
      },
      encode: (n) => 'p' + String(n),
    },
  ],
  target: targetSummary,
  seats: {
    stat: (position, side) => {
      const score = decodeHearts(position)?.scores[seatOfSide(side)];
      return score === undefined
        ? null
        : { label: t`Score`, value: String(score) };
    },
    facts: () => [],
    out: () => false,
  },
  createBoard: boardOnly(HeartsBoard),
  turnStatus: (position, viewer, committed, nameOf) => {
    const decoded = decodeHearts(position);
    return decoded?.phase === 'pass'
      ? passHeading(
          positionRules(decoded).passing === 'none'
            ? 'hold'
            : passDirection(decoded.deal),
          viewer !== null && committed.includes(viewer) ? 'sent' : 'choosing'
        )
      : tableCenter(
          {
            position,
            committed,
            commitment:
              viewer !== null && committed.includes(viewer) ? '' : null,
          },
          viewer,
          nameOf
        ) || null;
  },
  result: (position, winner) => {
    const scores = decodeHearts(position)?.scores ?? [];
    return {
      scoreLabel: t`Score`,
      standings: standingsByScore({
        winner,
        sides: GAME_SIDES,
        score: (side) => scores[seatOfSide(side)] ?? 0,
        best: 'lowest',
      }),
    };
  },
};
