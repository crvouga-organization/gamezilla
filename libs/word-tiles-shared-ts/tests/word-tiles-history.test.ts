import { expect, test } from 'bun:test';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { decodePosition, encodePosition } from '../src/word-tiles-position';
import { WORD_TILES_RULES, wordTilesHands } from '../src/word-tiles-rules';

for (const seats of [2, 3, 4] as const) {
  const rules = WORD_TILES_RULES[seats];
  test(
    seats +
      ' seats validate supplied match and session histories before another public action',
    async () => {
      await rules.prepare?.();
      const initial = rules.initial();
      const hidden = wordTilesHands.deal(initial, () => 0.75);
      const actions = ['pass', 'pass'];
      const position = rules.replay(actions, 2);
      const decision = wordTilesHands.resolve(position, 'pass', hidden);
      if ('refusal' in decision) throw new Error(decision.refusal);
      const history = actions.join(' ');
      const expected = rules.replay([...actions, decision.action], 3);
      for (const [text, log] of [
        [history, []],
        ['', actions],
        [history, actions],
      ] as const) {
        const next = present(
          rules.play(position, decision.action, text, log),
          'accepted'
        );
        expect(next.position).toBe(expected);
        expect(next.history).toBe('pass pass pass');
        expect(rules.moves(position, text, log).at(-1)?.after).toBe(position);
      }
      expect(rules.play(position, decision.action, '', [])?.position).toBe(
        expected
      );
      for (const [text, log] of [
        ['pass', []],
        ['', ['pass']],
        ['pass swap:1', actions],
        [history, ['pass', 'swap:1']],
        ['pass invalid', []],
        ['', ['play:h8c.i8a.j8t']],
      ] as const) {
        expect(rules.play(position, decision.action, text, log)).toBeNull();
        expect(rules.moves(position, text, log)).toEqual([]);
      }
    }
  );

  test(
    seats +
      ' seats cannot spend a third blank or duplicate a unique tile in a placement or replay',
    () => {
      const start = rules.initial();
      const initial = present(decodePosition(start), 'start');
      const twoBlanks = 'play:h8c.i8a.j8T';
      const cat = rules.replay([twoBlanks], 1);
      expect(rules.recognizes(cat)).toBe(true);
      expect(rules.play(cat, 'play:k8s', twoBlanks, [])).toBeNull();
      expect(() => rules.replay([twoBlanks, 'play:k8s'], 2)).toThrow(
        'cannot replay'
      );
      expect(rules.play(cat, 'play:k8S', twoBlanks, [])?.position).toBe(
        rules.replay([twoBlanks, 'play:k8S'], 2)
      );
      for (const action of ['play:h8c.i8a.j8t', 'play:h8Z.i8A.j8Z']) {
        expect(rules.play(start, action, '', [])).toBeNull();
        expect(() => rules.replay([action], 1)).toThrow('cannot replay');
      }
      for (const patch of [
        { bag: 0 },
        {
          board: '.'.repeat(112) + 'cat' + '.'.repeat(110),
          bag: initial.bag - 3,
        },
        {
          board: '.'.repeat(112) + 'ZAZ' + '.'.repeat(110),
          bag: initial.bag - 3,
        },
      ]) {
        const invalid = encodePosition({ ...initial, ...patch });
        expect(rules.recognizes(invalid)).toBe(false);
        expect(rules.canWin(invalid, 'white')).toBe(false);
        expect(rules.legal(invalid)).toEqual([]);
        expect(rules.play(invalid, 'pass', '', [])).toBeNull();
      }
    }
  );
}
