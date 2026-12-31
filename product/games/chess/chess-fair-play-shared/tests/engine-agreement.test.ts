import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { present } from '@platform/assert-shared/present';
import { finished } from '@product/chess-companion-shared/slices';
import {
  CHESS_AGREEMENT_MODEL,
  evaluateChessMoves,
} from '@product/chess-fair-play-shared/chess-engine-agreement';
import {
  agreementAcross,
  agreementWorthALook,
  type EngineAgreement,
  engineAgreement,
  type MoveEvaluation,
} from '@product/game-analysis-shared/engine-agreement';
import {
  type AgreementSample,
  readMoves,
  type WrittenPlay,
} from '../scripts/agreement-sample';
import { replay } from '../scripts/computer-games';

const SAMPLE: AgreementSample = JSON.parse(
  readFileSync(
    new URL('./fixtures/engine-agreement.json', import.meta.url),
    'utf8'
  )
);
const TYPICAL_RATING = 1_800;
const STRONG = 2_200;

type Change = (moves: readonly MoveEvaluation[]) => readonly MoveEvaluation[];
type Matches = readonly EngineAgreement[];

function scoresOf(
  plays: readonly WrittenPlay[],
  change: Change = (moves) => moves
): Matches {
  return plays
    .map(({ moves, rating }) =>
      engineAgreement(
        change(readMoves(moves)),
        { side: 'white', rating },
        CHESS_AGREEMENT_MODEL
      )
    )
    .filter((score) => score !== null);
}

function groupsOf(matches: Matches, size: number): Matches[] {
  return Array.from({ length: Math.floor(matches.length / size) }, (_, index) =>
    matches.slice(index * size, (index + 1) * size)
  );
}

function computer(level: string, size = 5, rating = TYPICAL_RATING): Matches[] {
  const played = present(SAMPLE.computers[level], 'matches of this computer');
  return groupsOf(scoresOf(played.map((moves) => ({ moves, rating }))), size);
}

function listed(groups: readonly Matches[]) {
  return {
    listed: groups.filter(agreementWorthALook).length,
    of: groups.filter((matches) => agreementAcross(matches) !== null).length,
  };
}

const highest = (groups: readonly Matches[]) =>
  Math.max(...groups.map((matches) => agreementAcross(matches) ?? 0));

const mean = (matches: Matches) =>
  matches.reduce((total, { standsOut }) => total + standsOut, 0) /
  matches.length;

const helped =
  (every: number): Change =>
  (moves) =>
    moves.map((move, index) =>
      index % every === 0 ? { ...move, matched: true, played: move.best } : move
    );

const people = SAMPLE.people.map((plays) => scoresOf(plays));

const isStrong = (plays: readonly WrittenPlay[]) =>
  plays.every(({ rating }) => rating >= STRONG);

const underrated = (plays: readonly WrittenPlay[]) =>
  plays.map((play) => ({ ...play, rating: play.rating - 400 }));

describe('honest people, five matches each', () => {
  test('nobody is put on the list, and nobody comes near the line', () => {
    expect(SAMPLE.people).toHaveLength(141);
    expect(listed(people)).toEqual({ listed: 0, of: 115 });
    expect(highest(people)).toBeLessThan(2.5);
  });

  test('one match is as close to the engine as the rating says', () => {
    const matches = people.flat();
    expect(matches).toHaveLength(669);
    expect(Math.abs(mean(matches))).toBeLessThan(0.25);
  });

  test('strong play is not closer to the line', () => {
    const strong = SAMPLE.people
      .filter(isStrong)
      .map((plays) => scoresOf(plays));
    expect(listed(strong)).toEqual({ listed: 0, of: 40 });
    expect(highest(strong)).toBeLessThan(2);
  });

  test('a rating 400 points too low lists nobody', () => {
    const groups = SAMPLE.people.map((plays) => scoresOf(underrated(plays)));
    expect(listed(groups)).toEqual({ listed: 0, of: 115 });
  });
});

describe('computers', () => {
  test.each([
    { level: 'hard', groups: 7 },
    { level: 'deep', groups: 3 },
  ])('any five matches of the $level computer are found', (computers) => {
    for (const rating of [TYPICAL_RATING, 2_600]) {
      const found = computer(computers.level, 5, rating);
      expect(listed(found)).toEqual({
        listed: computers.groups,
        of: computers.groups,
      });
    }
  });

  test('the medium computer errs on purpose, so five matches find half of it', () => {
    expect(listed(computer('medium', 5))).toEqual({ listed: 2, of: 4 });
    expect(listed(computer('medium', 10))).toEqual({ listed: 2, of: 2 });
  });

  test('the easy computer plays unlike the engine and is not found', () => {
    expect(listed(computer('easy'))).toEqual({ listed: 0, of: 2 });
  });
});

test.each([
  { every: 2, found: 114 },
  { every: 3, found: 50 },
  { every: 4, found: 16 },
])(
  'of 115 people who take every choice number $every from the engine, five matches find $found',
  ({ every, found }) => {
    const groups = SAMPLE.people.map((plays) => scoresOf(plays, helped(every)));
    expect(listed(groups)).toEqual({ listed: found, of: 115 });
  }
);

const PLAYED =
  'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Nc3 b5 Bb3 b4 Nd5 Nxe4 d3 Nd6 Qe1 O-O Bd2 Bf6 Nxb4 Nxb4 Bxb4 Rb8 Bc3 e4 dxe4 Bxc3 bxc3 Bb7 e5 Ne4 c4 d6 Rd1 Qe7 Rd4 dxe5 Rxe4 Bxe4 Qxe4 Rbe8 Ba4 c6 Bxc6 Rc8 Qxe5 Qa3 Nd4 Qxa2 Nf5 f6 Bd5+ Kh8 Qe7 Rg8 Bxg8 Rxg8';

test('the engine still judges as it did when it was measured', () => {
  const evaluations = finished(evaluateChessMoves(replay(PLAYED.split(' '))));
  const standsOut = (side: string) =>
    engineAgreement(
      evaluations,
      { side, rating: TYPICAL_RATING },
      CHESS_AGREEMENT_MODEL
    )?.standsOut ?? 0;
  expect(Math.abs(standsOut('white') - 3.54)).toBeLessThan(0.5);
  expect(Math.abs(standsOut('black') - 4.15)).toBeLessThan(0.5);
}, 30_000);
