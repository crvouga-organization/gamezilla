import { expect, test } from 'bun:test';
import { replayBattleship } from '@libs/battleship-shared-ts/battleship-position';
import { rules, setupRules } from './battleship-oracle';

const rows =
  'fleet:carrier@a1h;battleship@a3h;cruiser@a5h;submarine@a7h;destroyer@a9h';
const columns =
  'fleet:carrier@a1v;battleship@b1v;cruiser@c1v;submarine@d1v;destroyer@e1v';
const fleets = { white: columns, black: rows };

test('distinct hidden fleets give identical public transcripts until a shot distinguishes them', () => {
  const shots = [
    'a1:hit',
    'a1:hit',
    'j10:miss',
    'j10:miss',
    'b1:hit',
    'b1:hit',
    'c1:hit',
    'c1:hit',
  ];
  const history: string[] = [];
  for (const [index, expected] of shots.entries()) {
    const before = 'bs:1:' + history.join(',');
    const cell = expected.split(':')[0] ?? '';
    for (const white of [rows, columns]) {
      for (const black of [rows, columns]) {
        expect(setupRules.resolve(before, cell, { white, black })).toBe(
          expected
        );
      }
    }
    const after = 'bs:1:' + [...history, expected].join(',');
    const label = cell.toUpperCase() + (cell === 'j10' ? ' miss' : ' hit');
    expect(rules.play(before, expected, '', history)).toEqual({
      position: after,
      history: [...history, expected].join(','),
      turn: index % 2 === 0 ? 'black' : 'white',
      label,
      winner: null,
      reason: null,
    });
    history.push(expected);
    expect(rules.replay(history, history.length)).toBe(after);
    expect(rules.moves(after, '', history).at(-1)).toEqual({
      before,
      after,
      label,
    });
  }
  const before = 'bs:1:' + history.join(',');
  expect(setupRules.resolve(before, 'a2', fleets)).toBe('a2:miss');
  expect(
    setupRules.resolve(before, 'a2', { white: rows, black: columns })
  ).toBe('a2:hit');
  expect(setupRules.resolve(before + ',a2:miss', 'a2', fleets)).toBe('a2:hit');
});

test('a ship reveals only its own cells at the final classic hit and powers omit its layout', () => {
  const first = 'bs:1:b9:hit,j10:miss';
  expect(setupRules.resolve(first, 'a9', fleets)).toBe(
    'a9:sunk:destroyer:a9+b9'
  );
  expect(
    setupRules.resolve('bs:2:streak:streak/single/b9:hit', 'a9', fleets)
  ).toBe('streak/single/a9:sunk:destroyer');
  for (const mode of ['arcade', 'combo']) {
    const position = 'bs:2:' + mode + ':';
    expect(setupRules.resolve(position, 'row/a9', fleets)).toBe(
      mode + '/row/a9:hit+b9:sunk:destroyer'
    );
    for (const black of [rows, columns]) {
      expect(setupRules.resolve(position, 'row/b1', { ...fleets, black })).toBe(
        mode + '/row/b1:hit+a1:hit+c1:hit'
      );
    }
  }
});

test('opening move validation refuses fabricated outcomes, repeated targets, missing fleets and disabled powers', () => {
  for (const invalid of [
    'A1',
    'a1:hit',
    'k1',
    'a11',
    'row/a1',
    'pulse/a1',
    'column/a1',
    'a1/extra',
  ])
    expect(setupRules.resolve('bs:1:', invalid, fleets)).toBeNull();
  for (const black of [
    '',
    rows.replace('a9h', 'a1h'),
    rows.replace('a9h', 'j10h'),
  ]) {
    expect(setupRules.accept(black)).toBeNull();
    expect(setupRules.resolve('bs:1:', 'a1', { ...fleets, black })).toBeNull();
  }
  expect(setupRules.resolve('bs:1:a1:hit,j10:miss', 'a1', fleets)).toBeNull();
  expect(setupRules.resolve('bs:2:combo:', 'row/a1/extra', fleets)).toBeNull();
});

test('each side spends its own power once and subsequent volleys skip previously targeted neighbours', () => {
  const first = 'arcade/row/b1:hit+a1:hit+c1:hit';
  const once = 'bs:2:arcade:' + first;
  expect(setupRules.resolve(once, 'row/b1', fleets)).toBe(first);
  const twice = once + ',' + first;
  expect(setupRules.resolve(twice, 'row/d1', fleets)).toBeNull();
  expect(setupRules.resolve(twice, 'column/b2', fleets)).toBe(
    'arcade/column/b2:miss+b3:hit'
  );
  expect(rules.legal(twice)).not.toContain('row/d1');
  expect(rules.legal(twice)).toContain('column/b2');
  expect(replayBattleship([first, first])?.spent).toEqual({
    white: ['row'],
    black: ['row'],
  });
});

test('full replay and live play reject reused or invented hits in declared sunk ships', () => {
  const prefix = [
    'a1:hit',
    'j1:miss',
    'b1:hit',
    'j2:miss',
    'd4:hit',
    'j3:miss',
    'e4:hit',
    'j4:miss',
    'b2:sunk:destroyer:b1+b2',
    'j5:miss',
  ];
  const before = 'bs:1:' + prefix.join(',');
  const valid = 'f4:sunk:cruiser:d4+e4+f4';
  expect(rules.play(before, valid, '', prefix)).not.toBeNull();
  expect(replayBattleship([...prefix, valid])).not.toBeNull();
  for (const shot of [
    'c1:sunk:cruiser:a1+b1+c1',
    'g4:sunk:cruiser:e4+f4+g4',
    'f5:sunk:cruiser:d4+e4+f5',
    'a1:hit',
    'f4:sunk:destroyer:e4+f4',
  ]) {
    expect(rules.play(before, shot, '', prefix)).toBeNull();
    expect(replayBattleship([...prefix, shot])).toBeNull();
  }
});

test('both application and replay reject truncated, reordered, repeated and cross-mode power rounds', () => {
  const start = 'bs:2:combo:';
  const first = 'combo/row/b1:hit+a1:hit+c1:hit';
  for (const action of [
    'combo/row/b1:hit+a1:hit',
    'combo/row/b1:hit+c1:hit+a1:hit',
    'combo/row/b1:hit+a1:hit+a1:hit',
    'arcade/row/b1:hit+a1:hit+c1:hit',
  ]) {
    expect(rules.play(start, action, '', [])).toBeNull();
    expect(replayBattleship([action], 'combo')).toBeNull();
  }
  const spent = 'combo/row/i1:miss+h1:miss+j1:miss';
  expect(rules.play(start + first, spent, '', [first])).toBeNull();
  expect(replayBattleship([first, spent])).toBeNull();
});

test('the seventeenth hit ends the volley immediately and awards victory only to its shooter', () => {
  const hits = [
    'a1:hit',
    'b1:hit',
    'c1:hit',
    'd1:hit',
    'e1:sunk:carrier',
    'a3:hit',
    'b3:hit',
    'c3:hit',
    'd3:sunk:battleship',
    'a5:hit',
    'b5:hit',
    'c5:sunk:cruiser',
    'a7:hit',
    'b7:hit',
    'c7:sunk:submarine',
    'a9:hit',
  ].map((shot) => 'combo/single/' + shot);
  const last = 'combo/pulse/b9:sunk:destroyer';
  const miss = 'combo/single/j10:miss';
  for (const shooter of ['white', 'black'] as const) {
    const history = shooter === 'white' ? hits : [miss, ...hits];
    const before = 'bs:2:combo:' + history.join(',');
    const final = before + ',' + last;
    expect(replayBattleship(history)?.turn).toBe(shooter);
    expect(replayBattleship(history)?.winner).toBeNull();
    const setups = { white: rows, black: rows };
    expect(setupRules.resolve(before, 'pulse/b9', setups)).toBe(last);
    expect(rules.play(before, last, '', history)).toMatchObject({
      winner: shooter,
      reason: 'fleet sunk',
      position: final,
    });
    expect(replayBattleship([...history, last])?.winner).toBe(shooter);
    expect(rules.legal(final)).toEqual([]);
    expect(setupRules.resolve(final, 'j9', setups)).toBeNull();
    expect(rules.play(before, last + '+c9:miss', '', history)).toBeNull();
    expect(replayBattleship([...history, last, miss])).toBeNull();
  }
});

test.each(['classic', 'streak', 'arcade', 'combo'] as const)(
  '%s replay requires an exact ply and counts a whole round as one action',
  (mode) => {
    const start = mode === 'classic' ? 'bs:1:' : `bs:2:${mode}:`;
    const tag = mode === 'classic' ? '' : `${mode}/single/`;
    const first =
      mode === 'arcade' || mode === 'combo'
        ? `${mode}/row/b1:hit+a1:hit+c1:hit`
        : tag + 'a1:hit';
    const actions = [first, tag + 'j10:miss'];
    expect(rules.replay(actions, 0)).toBe(start);
    expect(rules.replay(actions, 1)).toBe(start + first);
    expect(rules.replay(actions, 2)).toBe(start + actions.join(','));
    for (const ply of [-1, 0.5, 1.5, 3, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => rules.replay(actions, ply)).toThrow(
        'Invalid Battleship replay position'
      );
    }
    const corrupt = [...actions, 'not-a-round'];
    expect(rules.replay(corrupt, 2)).toBe(start + actions.join(','));
    expect(() => rules.replay(corrupt, 3)).toThrow(
      'Invalid Battleship action history'
    );
  }
);
