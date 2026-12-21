import { expect, test } from 'bun:test';
import {
  decodeBattleshipPosition,
  replayBattleship,
} from '@libs/battleship-shared-ts/battleship-position';
import { rules } from './battleship-oracle';

function transcript(shots: string[], mode: string) {
  const single = mode === 'classic' ? '' : mode + '/single/';
  return shots.flatMap((shot, i) => {
    const action = single + shot;
    return i === shots.length - 1 || mode === 'streak' || mode === 'combo'
      ? [action]
      : [action, `${single + 'j'}${i + 1}` + ':miss'];
  });
}

for (const mode of ['classic', 'arcade', 'streak', 'combo']) {
  test(
    mode + ' sunk ships cannot share a hit or claim a cell hit later',
    () => {
      for (const shots of [
        ['a1:hit', 'j8:sunk:destroyer'],
        ['a1:hit', 'b1:hit', 'd4:hit', 'b2:sunk:destroyer', 'c1:sunk:cruiser'],
        ['a1:hit', 'b1:hit', 'b2:sunk:destroyer', 'b3:hit', 'c1:sunk:cruiser'],
      ]) {
        const history = transcript(shots, mode);
        const before = rules.replay(history, history.length - 1);
        expect(rules.play(before, history.at(-1) ?? '', '', [])).toBeNull();
        expect(replayBattleship(history)).toBeNull();
        expect(() => rules.replay(history, history.length)).toThrow(
          'Invalid Battleship action history'
        );
      }
    }
  );
}

test('ambiguous destroyer placement preserves both possible cruisers and rejects impossible mixed claims', () => {
  const prefix = ['a1:hit', 'b1:hit', 'b3:hit', 'd4:hit', 'b2:sunk:destroyer'];
  for (const last of ['c1:sunk:cruiser:a1+b1+c1', 'b4:sunk:cruiser:b3+b4+b5']) {
    const actions = transcript(
      [...prefix.slice(0, 4), 'b5:hit', 'b2:sunk:destroyer', last],
      'classic'
    );
    expect(replayBattleship(actions)).not.toBeNull();
    expect(rules.replay(actions, actions.length)).toBe(
      'bs:1:' + actions.join(',')
    );
  }
  const invalid = transcript(
    [...prefix, 'b4:sunk:cruiser:b2+b3+b4'],
    'classic'
  );
  expect(replayBattleship(invalid)).toBeNull();
  const reused = transcript(
    [
      'a1:hit',
      'b1:hit',
      'd4:hit',
      'b2:sunk:destroyer',
      'c1:sunk:cruiser:a1+b1+c1',
    ],
    'classic'
  );
  expect(replayBattleship(reused)).toBeNull();
});

test('one replay action cannot smuggle two turns', () => {
  expect(() => rules.replay(['a1:hit,j1:miss'], 1)).toThrow(
    'Invalid Battleship action history'
  );
});

test('cold streak replay identifies the same shooter as incremental play', () => {
  const actions = ['streak/single/a1:hit', 'streak/single/b1:hit'];
  let position = 'bs:2:streak:';
  for (const action of actions)
    position = rules.play(position, action, '', [])?.position ?? '';
  const replayed = replayBattleship(actions);
  expect(replayed?.lastMover).toBe('white');
  expect(replayed).toEqual(decodeBattleshipPosition(position));
});
