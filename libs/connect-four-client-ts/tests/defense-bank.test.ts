import { expect, test } from 'bun:test';
import {
  type ConnectFour,
  decodeConnectFour,
} from '@libs/connect-four-shared-ts/connect-four';
import { encodeConfigTag } from '@libs/connect-four-shared-ts/connect-four-config';
import {
  connectFourBots,
  connectFourRules as rules,
} from '@libs/connect-four-shared-ts/connect-four-rules';
import { defenseBank } from '../src/connect-four-defenses';

const exercises = [
  ['c71', [0, 0], ['4']],
  ['c72', [1, 1], ['2']],
  ['c73', [2, 2], ['2']],
  ['c81', [0, 0], ['6']],
  ['c82', [1, 0], ['6']],
  ['c83', [2, 2], ['4']],
  ['c91', [0, 0], ['2']],
  ['c92', [1, 1], ['3']],
  ['c93', [1, 1], ['1']],
  ['p71', [0, 0], ['5']],
  ['p72', [1, 0], ['p4', 'p5', 'p6']],
  ['p73', [1, 1], ['p5']],
  ['p81', [0, 0], ['3']],
  ['p82', [1, 1], ['p5']],
  ['p83', [1, 1], ['4', 'p3']],
  ['p91', [0, 0], ['p4', 'p6']],
  ['p92', [1, 1], ['p5']],
  ['p93', [2, 2], ['p5', 'p8']],
] as const;

function yellowWon(before: ConnectFour, position: string) {
  const after = decodeConnectFour(position);
  return after.result === 2 || after.scores[1] > before.scores[1];
}

function winningReplies(game: ConnectFour, position: string) {
  return rules.legal(position).filter((reply) => {
    const end = rules.play(position, reply, '', []);
    if (!end) throw new Error('Illegal reply ' + reply);
    return yellowWon(game, end.position);
  });
}

function checkFeedback(
  game: ConnectFour,
  feedback: string | null | undefined,
  wins: readonly string[]
) {
  expect(feedback).toContain(
    game.scores[1] + 1 === game.config.targetWins ? 'match' : 'round'
  );
  if (!wins.length) expect(feedback).toContain('immediately');
  for (const reply of wins) {
    const token = reply.slice(reply.lastIndexOf(':') + 1);
    const kind = token.startsWith('p') ? 'pop' : 'drop in';
    expect(feedback).toContain(
      `${kind + ' column '}${Number(token.at(-1)) + 1}`
    );
  }
  expect(feedback?.match(/column/g) ?? []).toHaveLength(wins.length);
}

test('each configuration has its own board and practice identity', () => {
  expect(defenseBank).toHaveLength(exercises.length);
  expect(new Set(defenseBank.map((step) => step.id)).size).toBe(
    exercises.length
  );
  expect(
    new Set(
      defenseBank.map((step) =>
        decodeConnectFour(step.initial()).board.join('')
      )
    ).size
  ).toBe(exercises.length);
});

test.each(exercises)(
  '%s checks every drop and pop, including round wins',
  (tag, scores, solutions) => {
    const drill = defenseBank.find(
      (d) => encodeConfigTag(decodeConnectFour(d.initial()).config) === tag
    );
    if (!drill) throw new Error('Missing exercise ' + tag);
    const start = drill.initial();
    const game = decodeConnectFour(start);
    expect(game.turn).toBe(1);
    expect(game.result).toBe(0);
    expect(game.scores).toEqual([...scores]);
    expect(game.round).toBe(scores[0] + scores[1] + 1);
    const accepted = [];
    for (const action of rules.legal(start)) {
      const move = rules.play(start, action, '', []);
      if (!move) throw new Error('Illegal move ' + action);
      const after = decodeConnectFour(move.position);
      expect(after.result).not.toBe(1);
      expect(after.scores[0]).toBe(game.scores[0]);
      const immediate = yellowWon(game, move.position);
      const wins = immediate ? [] : winningReplies(game, move.position);
      const safe = !immediate && wins.length === 0;
      const feedback = drill.mistakePrompt?.(action, start, 0);
      if (safe) {
        accepted.push(action);
        expect(feedback).toBeNull();
        expect(after.round).toBe(game.round);
        expect(after.result).toBe(0);
      } else {
        checkFeedback(game, feedback, wins);
      }
      expect(drill.play(start, action, 0)).toBe(safe ? move.position : null);
      expect(drill.reachedGoal?.(move.position, 1)).toBe(safe);
      expect(drill.reachedGoal?.(move.position, 0)).toBe(false);
      expect(drill.play(start, action, 1)).toBeNull();
      expect(drill.play(move.position, action, 0)).toBeNull();
    }
    expect(accepted).toEqual(
      solutions.map((token) => (tag === 'c71' ? token : tag + ':' + token))
    );
    expect(drill.play(start, 'p99:p9', 0)).toBeNull();
  }
);

test.each(exercises)(
  '%s computer replies after a safe defense preserve the selected board and series',
  (tag, scores, solutions) => {
    const drill = defenseBank.find(
      (d) => encodeConfigTag(decodeConnectFour(d.initial()).config) === tag
    );
    if (!drill) throw new Error('Missing exercise ' + tag);
    for (const token of solutions) {
      const action = tag === 'c71' ? token : tag + ':' + token;
      const position = drill.play(drill.initial(), action, 0);
      if (!position) throw new Error('Missing safe alternative ' + action);
      const legal = rules.legal(position);
      for (const level of connectFourBots.difficulties) {
        const reply = connectFourBots.choose(position, level, () => 0.5, null);
        if (!reply) throw new Error('Missing response to ' + action);
        expect(legal).toContain(reply);
        const move = rules.play(position, reply, '', []);
        if (!move) throw new Error('Invalid response ' + reply);
        const after = decodeConnectFour(move.position);
        expect(encodeConfigTag(after.config)).toBe(tag);
        expect(after.scores).toEqual([...scores]);
        expect(move.turn).toBe('white');
      }
    }
  }
);
