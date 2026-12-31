import { plural, t } from '@lingui/core/macro';
import {
  createSteadyMemo,
  createSteadySignal,
} from '@platform/clock-client/steady';
import type { GamePlayerName } from '@platform/turn-game-shared/game-frame';
import { cardLabel, dealPoints } from '@product/hearts-shared/card-values';
import {
  type PracticeEnding,
  practiceEnding,
} from '@product/hearts-shared/hearts-ending';
import {
  type HeartsPosition,
  positionRules,
} from '@product/hearts-shared/hearts-position';
import { type Seat, sideOfSeat } from '@product/hearts-shared/seating';
import { createMemo } from 'solid-js';
import { heartsSeatName } from './hearts-copy';
import { tableCard } from './hearts-table-view';

type Choice = PracticeEnding['best'];
type Name = (seat: Seat) => string;

function question(ending: PracticeEnding, name: Name) {
  const format = ending.position.format === 'spot' ? t`Spot` : t`Classic`;
  const player = name(ending.seat);
  const cards = ending.others
    .map((other) => `${name(other.seat)} ${cardLabel(other.card)}`)
    .join(', ');
  return t`${format} · Play last on trick 12 as ${player}. Which card gives the lower deal score? The others have one card left each — ${cards}.`;
}

function outcome(ending: PracticeEnding, choice: Choice, name: Name) {
  const card = cardLabel(choice.card);
  const first = name(choice.winner);
  const last = name(choice.lastWinner);
  const points = plural(choice.points, { one: '# point', other: '# points' });
  const final = plural(choice.lastPoints, {
    one: '# point',
    other: '# points',
  });
  const result = t`${card} gives ${first} ${points} and ${last} the final ${final}.`;
  if (choice.shooter === undefined) {
    const other = ending.choices.find((option) => option !== choice);
    if (other?.shooter === undefined) return result;
    const player = name(other.shooter);
    const alternative = cardLabel(other.card);
    return other.sweep === 'sun'
      ? t`${result} With ${alternative}, ${player} would shoot the sun.`
      : t`${result} With ${alternative}, ${player} would shoot the moon.`;
  }
  const shooter = name(choice.shooter);
  const rules = positionRules(ending.position);
  const score = choice.scores[choice.shooter];
  if (choice.sweep === 'sun')
    return t`${result} ${shooter} shoots the sun and scores ${score}.`;
  if (rules.jackOfDiamonds || rules.moon !== 'add')
    return t`${result} ${shooter} shoots the moon and scores ${score}.`;
  const total = dealPoints(rules);
  return t`${result} ${shooter} shoots the moon and scores 0. Everyone else adds ${total}.`;
}

function comparison(ending: PracticeEnding, choice: Choice, name: Name) {
  const player = name(ending.seat);
  const actual = cardLabel(ending.actual.card);
  const scores = ending.choices
    .map(
      (option) =>
        `${cardLabel(option.card)} ${option.score < 0 ? '' : '+'}${option.score}`
    )
    .join(' · ');
  const verdict =
    choice === ending.best ? t`Lower deal score.` : t`Try the other card.`;
  return t`Final trick · ${verdict} ${outcome(ending, choice, name)} ${player}’s deal scores — ${scores}. Played in the deal — ${actual}.`;
}

function practicePosition(
  ending: PracticeEnding | null,
  choice: Choice | undefined
) {
  const before = ending?.position;
  if (!before || !choice) return before;
  return {
    ...before,
    phase: 'done' as const,
    plays: [...before.plays, choice.card, ...choice.lastCards],
    last: choice.scores,
    scores: before.scores.map((score, i) => score + (choice.scores[i] ?? 0)),
  };
}

export function useEndingPractice(
  deal: () => HeartsPosition | null,
  nameOf: GamePlayerName
) {
  const name = (seat: Seat) =>
    nameOf(sideOfSeat(seat)) ?? heartsSeatName(sideOfSeat(seat));
  const ending = createSteadyMemo(() => {
    const completed = deal();
    return completed?.phase === 'done' ? practiceEnding(completed) : null;
  });
  const [open, setOpen] = createSteadySignal(ending, () => false);
  const [selected, choose] = createSteadySignal(
    open,
    (): Choice | undefined => undefined
  );
  const active = () => (open() ? ending() : null);
  const shown = createMemo(() => practicePosition(active(), selected()));
  const cards = createMemo(() =>
    active()?.choices.map((choice) => ({
      ...tableCard(choice.card),
      enabled: true,
      selected: choice === selected(),
    }))
  );
  function caption() {
    const game = active();
    const choice = selected();
    if (!game) return '';
    return choice ? comparison(game, choice, name) : question(game, name);
  }
  return {
    active,
    cards,
    caption,
    select(card: string) {
      choose(active()?.choices.find((choice) => choice.card === card));
    },
    shown,
    stepLabel: () => (selected() ? t`Try again` : t`Return to recorded trick`),
    step() {
      if (selected()) choose(undefined);
      else setOpen(false);
    },
    action: (testId: string) =>
      ending()
        ? {
            label: open() ? t`Back to review` : t`Practice ending`,
            enabled: true,
            testId: `${testId}-ending`,
            onActivate: () => setOpen(!open()),
          }
        : undefined,
  };
}
