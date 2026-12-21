import { expect, test } from 'bun:test';
import {
  quoridorHillRules,
  quoridorRules,
} from '@libs/quoridor-shared-ts/quoridor-rules';

const sides = ['white', 'black', 'red', 'blue'] as const;
for (const [mode, rules, foreign, line] of [
  [
    'classic',
    quoridorRules,
    quoridorHillRules,
    'd1,e8,d2,e7,d3,e6,d4,e5,d5,e4,d6,e3,d7,e2,d8,e1',
  ],
  [
    'hill',
    quoridorHillRules,
    quoridorRules,
    'e2,a4,e8,h5,e3,a3,e7,g5,e4,a2,e6,f5,d4,a1,d6,e5',
  ],
] as const) {
  test(mode + ' eligibility follows the board, seat and final result', () => {
    const actions = line.split(',');
    const final = rules.replay(actions, actions.length);
    for (const side of sides) {
      expect(rules.canWin(rules.initial(), side)).toBe(
        mode === 'hill' || side === 'white' || side === 'black'
      );
      expect(rules.canWin(final, side)).toBe(
        side === (mode === 'hill' ? 'blue' : 'black')
      );
      expect(rules.canWin(foreign.initial(), side)).toBe(false);
      expect(rules.canWin(rules.initial() + 'e2,e2', side)).toBe(false);
      expect(rules.canWin(final + ',h8v', side)).toBe(false);
    }
  });
  test(
    mode +
      ' rejects stale supplied transcripts while supporting both history conventions',
    () => {
      const actions = ['e2', 'a1h'];
      const save = rules.replay(actions, 2);
      const expected = save + ',e2v';
      const history = actions.join(',');
      for (const [text, log] of [
        ['', []],
        ['', actions],
        [history, []],
        [history, actions],
      ] as const) {
        expect(rules.play(save, 'e2v', text, log)?.position).toBe(expected);
        expect(rules.moves(save, text, log)).toHaveLength(2);
      }
      for (const [text, log] of [
        ['e2', []],
        ['e2,a2h', actions],
        [history, ['e2']],
        ['', ['e2,a1h']],
        ['', ['e2', 'a2h']],
      ] as const) {
        expect(rules.play(save, 'e2v', text, log)).toBeNull();
        expect(rules.moves(save, text, log)).toEqual([]);
      }
      expect(rules.replay([...actions, 'pass'], 2)).toBe(save);
      expect(() => rules.replay([...actions, 'pass'], 3)).toThrow(
        'Invalid Quoridor action history'
      );
    }
  );
}
