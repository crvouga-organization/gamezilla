import { t } from '@lingui/core/macro';
import { deferredComponent } from '@platform/async-client/deferred-component';
import {
  fixedPlayers,
  type GameFrame,
  standingsByScore,
} from '@platform/turn-game-shared/game-frame';
import { GAME_SIDES } from '@platform/turn-game-shared/game-rules';
import { cardTablePlayfield } from '@product/hearts-board-client/playfield';
import { cardsPerPass, scoreLimit } from '@product/hearts-shared/hearts-limits';
import {
  decodeHearts,
  type HeartsRulesConfig,
  positionRules,
} from '@product/hearts-shared/hearts-position';
import {
  DEFAULT_HEARTS_RULES,
  targetScore,
} from '@product/hearts-shared/hearts-variants';
import { passDirection, seatOfSide } from '@product/hearts-shared/seating';
import type { JSX } from '@solidjs/web';
import { merge } from 'solid-js';
import { passHeading } from './hearts-copy';
import { useReviewDeal } from './hearts-scorebook';
import { tableCenter } from './hearts-table-view';

const HeartsBoard = deferredComponent(
  () => import('./hearts-board'),
  'HeartsBoard'
);

export { HeartsBoard as DeferredHeartsBoard };

function rulesOf(position: string) {
  const decoded = decodeHearts(position);
  return decoded === null ? DEFAULT_HEARTS_RULES : positionRules(decoded);
}

function customTarget(position?: string) {
  if (!position) return undefined;
  const rules = rulesOf(position);
  return scoreLimit(rules) !== targetScore(rules.format) ? rules : undefined;
}

const formats = [
  {
    value: 'classic',
    label: (at?: string) =>
      customTarget(at)?.format === 'classic' ? t`Classic` : t`Classic · 100`,
  },
  {
    value: 'quick',
    label: (at?: string) =>
      customTarget(at)?.format === 'quick' ? t`Quick` : t`Quick · 50`,
  },
  { value: 'single', label: () => t`One deal` },
  {
    value: 'spot',
    label: (at?: string) =>
      customTarget(at)?.format === 'spot' ? t`Spot` : t`Spot · 500`,
  },
] as const;

export function heartsHistoryVariant(position: string) {
  const format = rulesOf(position).format;
  return (
    formats.find((choice) => choice.value === format) ?? formats[0]
  ).label();
}

function baseTarget(rules: HeartsRulesConfig): string {
  const limit = scoreLimit(rules);
  if (rules.format === 'single') return t`One deal · Lowest score wins`;
  if (rules.format === 'spot')
    return t`Spot · Hearts 2–14 · Queen of spades 25 · Play to ${limit}`;
  return rules.format === 'quick'
    ? t`Quick · Play to ${limit}`
    : t`Classic · Play to ${limit}`;
}

function targetSummary(text: string): string {
  const labels = [baseTarget(rulesOf(text))];
  for (const { id, custom } of heartsFrame.options) {
    if (id === 'target' || custom?.visible?.(text) === false) continue;
    const change = custom?.change(text);
    if (change) labels.push(change);
  }
  return labels.join(' · ');
}

const scoring = () => t`Scoring`;
const passing = () => t`Passing and play`;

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
      read: (position) => rulesOf(position).format,
      encode: (value) => value,
      summary: (format) =>
        format === 'spot'
          ? t`Hearts score 2–14. The queen of spades scores 25.`
          : t`Lowest score wins.`,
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
      read: (position) => (rulesOf(position).jackOfDiamonds ? 'on' : 'off'),
      encode: (value) => `jd:${value}`,
      custom: {
        section: scoring,
        change: (at) =>
          rulesOf(at).jackOfDiamonds ? t`Jack of diamonds −10` : undefined,
      },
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
      read: (position) => rulesOf(position).moon,
      encode: (value) => `moon:${value}`,
      custom: {
        section: scoring,
        change: (at) => {
          const moon = rulesOf(at).moon;
          if (moon === 'sub') return t`Moon · Subtract from self`;
          return moon === 'choice' ? t`Moon choice` : undefined;
        },
      },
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
      read: (position) => (rulesOf(position).shootTheSun ? 'on' : 'off'),
      encode: (value) => `sun:${value}`,
      custom: {
        section: scoring,
        change: (at) =>
          rulesOf(at).shootTheSun ? t`Shoot the sun · Double` : undefined,
      },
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
      read: (position) => rulesOf(position).passing,
      encode: (value) => `pass:${value}`,
      custom: {
        section: passing,
        change: (at) =>
          rulesOf(at).passing === 'none' ? t`No passing` : undefined,
      },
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
      read: (position) => rulesOf(position).breaking,
      encode: (value) => `rules:${value}`,
      custom: {
        section: passing,
        change: (at) => {
          const rule = rulesOf(at).breaking;
          if (rule === 'qbreaks') return t`Q♠ breaks hearts`;
          if (rule === 't1points') return t`Points on trick 1`;
          return rule === 'open'
            ? t`Q♠ breaks hearts · Points on trick 1`
            : undefined;
        },
      },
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
      read: (position) => (rulesOf(position).rotateLead ? 'rotate' : 'clubs'),
      encode: (value) => 'lead:' + value,
      custom: {
        section: passing,
        change: (at) => (rulesOf(at).rotateLead ? t`Rotating lead` : undefined),
      },
    },
    {
      kind: 'count',
      id: 'target',
      label: () => t`Target score`,
      min: 1,
      max: 999,
      default: 100,
      read: (text) => scoreLimit(rulesOf(text)),
      encode: (n) => 'g' + String(n),
      restorePreset: (at) => rulesOf(at).format,
      custom: {
        section: scoring,
        visible: (at) => rulesOf(at).format !== 'single',
        change: (at) => {
          const rules = customTarget(at);
          return rules ? t`Play to ${scoreLimit(rules)}` : undefined;
        },
      },
    },
    {
      kind: 'count',
      id: 'pass-count',
      label: () => t`Cards per pass`,
      min: 1,
      max: 4,
      default: 3,
      read: (text) => cardsPerPass(rulesOf(text)),
      encode: (n) => 'p' + String(n),
      custom: {
        section: passing,
        visible: (at) => rulesOf(at).passing !== 'none',
        change: (at) => {
          const count = cardsPerPass(rulesOf(at));
          if (count === 3) return undefined;
          return count === 1 ? t`Pass one card` : t`Pass ${count} cards`;
        },
      },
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
  createBoard: (props) => {
    const reviewDeal = useReviewDeal(props);
    const board = merge(props, { reviewDeal });
    return {
      Board: () => HeartsBoard(board),
      actions: () => [],
      line: reviewDeal.line,
    };
  },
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
