import { beforeAll, expect, test } from 'bun:test';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { decodeHidden } from '../src/word-tiles-hidden';
import { requireLexicon, SHORT_LEXICON } from '../src/word-tiles-lexicon';
import { decodePosition } from '../src/word-tiles-position';
import {
  WORD_TILES_RULES,
  wordTilesBots,
  wordTilesHands,
} from '../src/word-tiles-rules';

beforeAll(async () => {
  await WORD_TILES_RULES[2].prepare?.();
});
const WONTS = 'play:f8=92.g8=64.h8=53.i8=83.j8=76';
const NONWORD = 'play:h8=92.i8=53';
function setup(mode: string, seats: 2 | 3 | 4) {
  const rules = WORD_TILES_RULES[seats];
  const config = present(rules.configuration, 'config');
  const start = present(config.apply(rules.initial(), mode), 'mode');
  const draws = [1 / 401, 0.25, 0.5, 0.75];
  const hidden = wordTilesHands.deal(start, () => draws.shift() ?? 0);
  return { rules, start, hidden };
}
function submit(position: string, hidden: string, proposal: string) {
  const resolved = wordTilesHands.resolve(position, proposal, hidden);
  if ('refusal' in resolved) throw new Error(resolved.refusal);
  const before = present(decodePosition(position), 'position');
  const rules = WORD_TILES_RULES[before.seats];
  const next = present(
    rules.play(position, resolved.action, '', []),
    'decision'
  );
  return {
    ...resolved,
    text: next.position,
    game: present(decodePosition(next.position), 'next'),
  };
}
for (const seats of [2, 3, 4] as const) {
  for (const mode of ['single', 'double', 'five']) {
    test(`${mode} challenge with ${seats} seats waits for a decision before drawing`, () => {
      const { start, hidden, rules } = setup(mode, seats);
      const offer = submit(start, hidden, WONTS);
      expect(offer.game.scores[0]).toBe(0);
      expect(offer.game.bag).toBe(100 - seats * 7);
      expect(decodeHidden(offer.hidden, seats)?.racks).toEqual(
        decodeHidden(hidden, seats)?.racks
      );
      expect(
        wordTilesHands.resolve(offer.text, 'pass', offer.hidden)
      ).toHaveProperty('refusal');
      const result = submit(offer.text, offer.hidden, 'challenge');
      expect(result.game.scores[0]).toBe(mode === 'five' ? 41 : 36);
      expect(result.game.turn).toBe(mode === 'double' ? 2 % seats : 1);
      expect(result.game.bag).toBe(offer.game.bag - 5);
      expect(result.game.pending).toBeUndefined();
      expect(rules.replay([offer.action, result.action], 2)).toBe(result.text);
    });
  }
  test(`unlisted play with ${seats} seats is removable or may stand`, () => {
    const { start, hidden } = setup('double', seats);
    const offer = submit(start, hidden, NONWORD);
    expect(
      wordTilesBots.choose(
        offer.text,
        'hard',
        () => 0,
        wordTilesHands.hand(offer.hidden, 'black')
      )
    ).toBe('challenge');
    const rejected = submit(offer.text, offer.hidden, 'challenge');
    expect(rejected.game.scoreless).toBe(1);
    expect(rejected.game.turn).toBe(1);
    expect(rejected.game.board).toBe('.'.repeat(225));
    expect(rejected.hidden).toBe(offer.hidden);
    const accepted = submit(offer.text, offer.hidden, 'accept');
    expect(accepted.game.board).toContain('WN');
    expect(accepted.game.turn).toBe(1);
    expect(accepted.game.scores[0]).toBe(10);
  });
}
test('short words keep their own pinned trie across layout changes and replay', () => {
  const { rules, start } = setup('short', 2);
  const words = requireLexicon(SHORT_LEXICON.key);
  expect(words.has('RETAINS')).toBe(true);
  expect(words.has('TRAINEES')).toBe(false);
  const config = present(rules.configuration, 'settings');
  const mini = present(config.apply(start, 'mini'), 'layout');
  const game = present(config.apply(mini, 'five'), 'challenge');
  const move = submit(
    game,
    wordTilesHands.deal(game, () => 0.5),
    'pass'
  );
  expect(move.game.lexicon).toBe(SHORT_LEXICON.key);
  expect(move.game.board).toHaveLength(121);
  expect(rules.replay([move.action], 1)).toBe(move.text);
  expect(config.restart(move.text)).toBe(game);
});
