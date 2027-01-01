import { beforeAll, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { sideReview } from '@platform/turn-game-shared/game-companion';
import { decodePosition } from '@product/word-tiles-shared/word-tiles-position';
import {
  WORD_TILES_RULES,
  wordTilesHands,
} from '@product/word-tiles-shared/word-tiles-rules';
import { wordTilesCompanion } from '../src/word-tiles-review';

beforeAll(async () => {
  await WORD_TILES_RULES[2].prepare?.();
});

const WN = 'play:h8=92.i8=53';
const WONTS = 'play:f8=92.g8=64.h8=53.i8=83.j8=76';

function resolve(position: string, hidden: string, proposal: string) {
  const result = wordTilesHands.resolve(position, proposal, hidden);
  if ('refusal' in result) throw new Error(result.refusal);
  return result;
}

function responses(mode: string, proposal: string, seats: 2 | 3 | 4 = 2) {
  const rules = WORD_TILES_RULES[seats];
  const start = present(
    rules.configuration?.apply(rules.initial(), mode),
    'start'
  );
  const draws = [1 / 401, 0.25, 0.5, 0.75];
  const rack = wordTilesHands.deal(start, () => draws.shift() ?? 0);
  const offer = resolve(start, rack, proposal);
  const pending = rules.replay([offer.action], 1);
  function answer(response: string) {
    const result = resolve(pending, offer.hidden, response);
    const actions = [offer.action, result.action];
    const position = rules.replay(actions, 2);
    const moves = rules.moves(position, '', actions);
    const review = wordTilesCompanion.review({ moves, viewer: 'black' });
    const play = present(review.next(), 'play');
    const verdict = present(review.next(), 'decision');
    expect(verdict.side).toBe('black');
    expect(verdict.ply).toBe(2);
    expect(verdict.better).toBeNull();
    return {
      game: present(decodePosition(position), 'after decision'),
      verdict,
      play,
      accuracy: sideReview([play, verdict], 'black').accuracy,
    };
  }
  return { accepted: answer('accept'), challenged: answer('challenge') };
}

test('accepting WN misses a challenge for the entire play', () => {
  const { accepted, challenged } = responses('double', WN);
  expect(accepted.game.scores).toEqual([10, 0]);
  expect(challenged.game.scores).toEqual([0, 0]);
  expect(accepted.accuracy).toBeLessThan(100);
  expect(accepted.verdict.grade).toBe('miss');
  expect(accepted.verdict.message).toContain('WN');
  expect(accepted.verdict.message).toContain('10 points');
  expect(accepted.verdict.message).toContain('challenge');
  expect(challenged.verdict.grade).toBe('good');
  expect(challenged.accuracy).toBe(100);
  expect(challenged.verdict.message).toContain('WN');
  expect(challenged.verdict.message).toContain('removed');
  expect(challenged.play.message).toContain('WN');
  expect(challenged.play.message).toContain('no points');
  expect(challenged.play.accuracy).toBeLessThan(100);
  expect(challenged.play.grade).toBe('mistake');
});

test('Single gives the same credit for either response to listed WONTS', () => {
  const { accepted, challenged } = responses('single', WONTS);
  expect(accepted.game).toEqual(challenged.game);
  expect(accepted.game.scores).toEqual([36, 0]);
  expect(challenged.accuracy).toBe(accepted.accuracy);
  expect(accepted.accuracy).toBe(100);
  expect(challenged.verdict.grade).toBe(accepted.verdict.grade);
  expect(challenged.verdict.message).toContain('no penalty');
  for (const answer of [accepted, challenged]) {
    expect(answer.verdict.message).toContain('WONTS');
    expect(answer.verdict.message).toContain('36 points');
  }
});

test('Double and Five explain the actual penalty, including at larger tables', () => {
  const double = responses('double', WONTS, 3);
  expect(double.challenged.game.turn).toBe(2);
  expect(double.challenged.verdict.message).toContain('lost a turn');
  const five = responses('five', WONTS, 4);
  expect(five.challenged.game.turn).toBe(1);
  expect(five.challenged.game.scores).toEqual([41, 0, 0, 0]);
  expect(five.challenged.verdict.message).toContain('five extra points');
  for (const { accepted, challenged } of [double, five]) {
    expect(accepted.verdict.grade).toBe('good');
    expect(accepted.accuracy).toBe(100);
    expect(challenged.verdict.grade).toBe('mistake');
    expect(challenged.accuracy).toBe(50);
    expect(challenged.verdict.message).toContain('WONTS');
  }
});

function reviewLast(settings: string, plays: string[]) {
  const rules = WORD_TILES_RULES[2];
  const actions = plays.map((play) => `${settings}~${play}`);
  const position = rules.replay(actions, actions.length);
  const moves = rules.moves(position, '', actions);
  const review = wordTilesCompanion.review({
    moves,
    from: actions.length - 1,
    viewer: null,
    quick: true,
  });
  return present(review.next(), 'last response');
}

test('quick review uses the pinned list and checks the cross words too', () => {
  const extension = [
    'play:d8T.e8R.f8A.g8I.h8N.i8E.j8E',
    'accept',
    'play:k8S',
    'accept',
  ];
  expect(reviewLast('r1.double', extension).grade).toBe('good');
  const short = reviewLast('r1.short.double', extension);
  expect(short.grade).toBe('miss');
  expect(short.message).toContain('TRAINEES');
  const crossing = reviewLast('r1.single', [
    'play:g8C.h8A.i8T',
    'accept',
    'play:g9X.h9I',
    'accept',
  ]);
  expect(crossing.grade).toBe('miss');
  expect(crossing.message).toContain('CX');
});

test('a failed Double challenge on the last play cannot cost another turn', () => {
  const final = reviewLast('r1.double', [
    'pass',
    'pass',
    'pass',
    'pass',
    'pass',
    'play:h8a.i8t',
    'overruled;end:9,9',
  ]);
  expect(final.grade).toBe('good');
  expect(final.accuracy).toBe(100);
  expect(final.message).toContain('AT scored 0 points');
  expect(final.message).toContain('no turn was lost');
});
