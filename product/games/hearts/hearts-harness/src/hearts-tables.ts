import { present } from '@platform/assert-shared/present';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import { parseCards } from '@product/hearts-shared/hearts-cards';
import {
  committedProposal,
  type HeartsHands,
  type HeartsLine,
} from './hearts-lines';

const SEATS: readonly GameSide[] = ['white', 'black', 'red', 'blue'];

function cards(text: string): readonly string[] {
  const parsed = parseCards(text.replaceAll(' ', ''));
  if (parsed === null) throw new Error(`${text} is not a set of cards`);
  return parsed;
}

function perSide<Value>(
  valueOf: (side: GameSide) => Value
): Record<GameSide, Value> {
  return {
    white: valueOf('white'),
    black: valueOf('black'),
    red: valueOf('red'),
    blue: valueOf('blue'),
  };
}

function written(hands: HeartsHands): HeartsHands {
  return perSide((side) => cards(hands[side]).join(''));
}

function leftOf(side: GameSide): GameSide {
  return present(
    SEATS[(SEATS.indexOf(side) + 1) % 4],
    'SEATS[(SEATS.indexOf(side) + 1) % 4]'
  );
}

function rightOf(side: GameSide): GameSide {
  return present(
    SEATS[(SEATS.indexOf(side) + 3) % 4],
    'SEATS[(SEATS.indexOf(side) + 3) % 4]'
  );
}

function passedLeft(after: HeartsHands): {
  readonly hands: HeartsHands;
  readonly pass: string;
} {
  const given = perSide((side) => cards(after[leftOf(side)]).slice(-3));
  const hands = perSide((side) => {
    const kept = cards(after[side]).filter(
      (card) => !given[rightOf(side)].includes(card)
    );
    return [...kept, ...given[side]].join('');
  });
  return {
    hands,
    pass: committedProposal(SEATS.map((side) => given[side].join(''))),
  };
}

export type HeartsTable = {
  readonly line: HeartsLine;
  readonly stages: Readonly<Record<string, number>>;
};

export function heartsTable(
  after: HeartsHands,
  play: string,
  stages: Readonly<Record<string, number>>
): HeartsTable {
  const { hands, pass } = passedLeft(after);
  const history = [pass, ...play.split(' ').filter((card) => card !== '')];
  return { line: { hands, history }, stages };
}

export function lineAt(at: HeartsTable, stage: string): HeartsLine {
  const played = at.stages[stage];
  if (!Object.hasOwn(at.stages, stage) || played === undefined) {
    throw new Error(`no stage ${stage} at this table`);
  }
  if (
    !Number.isSafeInteger(played) ||
    played < 0 ||
    played > at.line.history.length
  ) {
    throw new Error(`invalid history boundary for stage ${stage}`);
  }
  return { ...at.line, history: at.line.history.slice(0, played) };
}

export const PASSING_DEAL: HeartsHands = written({
  white: 'AS KS QS 2C 5C 6C 7C 8C 5D 6D 7D 2H 3H',
  black: 'AH KH QH JH TH 9C TC JC 8D 9D TD 2S 3S',
  red: 'KC AC 7S 8S 9S TS JS 4H 5H 6H 7H 8H 9H',
  blue: '2D 3D 4D JD QD KD AD 3C 4C QC 4S 5S 6S',
});

export const STAND_IN_FIRST_TWO_TRICKS: readonly string[] = [
  '2C',
  '*',
  '6C',
  'JC',
  'QC',
  '3C',
  '*',
  '7C',
];
