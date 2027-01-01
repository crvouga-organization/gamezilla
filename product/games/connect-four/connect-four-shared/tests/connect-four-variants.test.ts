import { describe, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import {
  decodeConnectFour,
  dropDisc,
  encodeConnectFour,
  newConnectFour,
  playStep,
} from '../src/connect-four';
import { chooseConnectFourStep } from '../src/connect-four-bot';
import {
  applyConfigChoice,
  DEFAULT_CONFIG,
  decodeConfigTag,
  encodeConfigTag,
} from '../src/connect-four-config';
import { connectFourCues } from '../src/connect-four-cues';
import { connectFourNoticeText } from '../src/connect-four-notice-text';
import { connectFourBots, connectFourRules } from '../src/connect-four-rules';
import {
  legalSteps,
  popDisc,
  poppableColumns,
} from '../src/connect-four-variants';

describe('Connect Four configuration and presets', () => {
  test('encodes and decodes all configuration tags and normalizes classic default to c4:1:', () => {
    const start = connectFourRules.initial();
    expect(start).toBe('c4:1:');
    const popStart = connectFourRules.configuration?.apply(start, 'pop-out');
    expect(popStart).toBe('c4:2:p71:');
    const widePop = connectFourRules.configuration?.apply(
      popStart ?? '',
      '8x7'
    );
    expect(widePop).toBe('c4:2:p81:');
    const bo3 = connectFourRules.configuration?.apply(
      widePop ?? '',
      'series-2'
    );
    expect(bo3).toBe('c4:2:p82:');
    const backClassic = connectFourRules.configuration?.apply(
      connectFourRules.configuration?.apply(
        connectFourRules.configuration?.apply(bo3 ?? '', 'classic') ?? '',
        '7x6'
      ) ?? '',
      'series-1'
    );
    expect(backClassic).toBe('c4:1:');
    expect(decodeConfigTag(encodeConfigTag(DEFAULT_CONFIG))).toEqual(
      DEFAULT_CONFIG
    );
    expect(applyConfigChoice(DEFAULT_CONFIG, 'invalid')).toBeNull();
  });

  test('configuration cannot change once a move has been played', () => {
    const afterOne = connectFourRules.play('c4:2:p71:', 'p71:3', '', []);
    expect(afterOne).not.toBeNull();
    expect(
      connectFourRules.configuration?.apply(afterOne?.position ?? '', '8x7')
    ).toBeNull();
    expect(
      connectFourRules.configuration?.restart(afterOne?.position ?? '')
    ).toBe('c4:2:p71:');
  });
});

describe('Pop Out variant rules', () => {
  test('allows popping only your own bottom disc and shifts the column down', () => {
    const config = { mode: 'pop-out', board: '7x6', targetWins: 1 } as const;
    let game = newConnectFour(config);
    expect(poppableColumns(game)).toEqual([]);
    game = dropDisc(game, 3) ?? game;
    expect(poppableColumns(game)).toEqual([]);
    game = dropDisc(game, 3) ?? game;
    expect(poppableColumns(game)).toEqual([3]);
    expect(popDisc(game, 2)).toBeNull();
    const afterPop = popDisc(game, 3);
    expect(afterPop).not.toBeNull();
    expect(afterPop?.board[3]).toBe(2);
    expect(afterPop?.board[10]).toBe(0);
    expect(
      connectFourCues({
        before: encodeConnectFour(game),
        after: encodeConnectFour(afterPop ?? game),
        action: 'p71:p3',
        mover: 'viewer',
      })
    ).toEqual(['push', 'land']);
  });

  test('simultaneous alignment on a pop awards victory to the popping player', () => {
    const config = { mode: 'pop-out', board: '7x6', targetWins: 1 } as const;
    let game = newConnectFour(config);
    for (const col of [2, 0, 0, 1, 1, 4, 3, 3, 3, 5, 2, 6]) {
      const next = dropDisc(game, col);
      if (next === null) throw new Error('expected legal drop');
      game = next;
    }
    expect(game.result).toBe(0);
    expect(game.turn).toBe(1);
    const popped = popDisc(game, 3);
    expect(popped).not.toBeNull();
    if (popped === null) return;
    expect(popped.result).toBe(1);
    expect(popped.winning).toEqual([7, 8, 9, 10]);
    expect(popped.otherLine).toEqual([3, 4, 5, 6]);
    expect(popped.board.slice(3, 7)).toEqual([2, 2, 2, 2]);
    expect(popped.lastPopAlignment).toBe('both');
    expect(decodeConnectFour(encodeConnectFour(popped))).toEqual(popped);
  });
});

describe('Pop Out finishes', () => {
  test('a pop can connect either side, both or neither without changing the rack', () => {
    for (const [record, column, alignment] of [
      ['p71:2,0,0,1,1,4,3,3,3,5,2,4', 3, 'mover'],
      ['p71:3,0,4,1,6,2,4,3', 3, 'opponent'],
      ['p81:6,2,0,0,1,1,4,3,3,3,5,2,6', 3, 'both'],
      ['p91:2,0,0,1,1,5,4,4,4,6,2,7,3,8,3,8', 4, 'both'],
      ['p91:2,0,0,1,1,5,4,4,4,6,2,7,3,7,3,6', 4, 'mover'],
      ['p71:0,1', 0, null],
    ] as const) {
      const game = decodeConnectFour('c4:2:' + record);
      const original = structuredClone(game);
      const next = popDisc(game, column);
      if (next === null) throw new Error('expected legal pop');
      expect(next.lastPopAlignment).toBe(alignment);
      if (alignment === 'both') {
        expect(next.otherLine).toEqual(
          Array.from({ length: game.connect }, (_, i) => column + i)
        );
        expect(
          next.otherLine?.every(
            (cell) => next.board[cell] === (game.turn === 1 ? 2 : 1)
          )
        ).toBe(true);
      } else expect(next.otherLine).toBeUndefined();
      expect(decodeConnectFour(encodeConnectFour(next))).toEqual(next);
      expect(game).toEqual(original);
      const result = next.result;
      if (alignment === null) expect(result).toBe(0);
      else if (alignment === 'opponent') expect(result).toBe(2);
      else expect(result).toBe(game.turn);
    }
  });
});

describe('Pop Out series finishes', () => {
  test('the next round clears both the alignment and the highlighted discs', () => {
    const setup = '2,0,0,1,1,4,3,3,3,5,2,6';
    const game = decodeConnectFour('c4:2:p72:' + setup);
    const advanced = present(popDisc(game, 3), 'first round pop');
    expect(advanced.otherLine).toBeUndefined();
    expect(advanced).toMatchObject({
      round: 2,
      scores: [1, 0],
      winning: [],
      lastPopAlignment: null,
    });
    const record = 'c4:2:p72:' + '0,1,p0,p1,'.repeat(147) + setup + ',p3';
    const drawn = decodeConnectFour(record);
    expect(drawn.otherLine).toBeUndefined();
    expect(drawn).toMatchObject({
      result: 3,
      winning: [],
      lastPopAlignment: null,
    });
  });

  test('a clinching pop survives match replay while a winning drop has no pop alignment', () => {
    const record = 'c4:2:p72:0,1,0,1,0,1,0,6,2,0,0,1,1,4,3,3,3,5,2,6,p3';
    const moves = connectFourRules
      .moves(record, '', [])
      .map((move) => present(move.action, 'recorded column action'));
    const replay = connectFourRules.replay(moves, moves.length);
    expect(replay).toBe(record);
    expect(decodeConnectFour(replay)).toMatchObject({
      result: 1,
      scores: [2, 0],
      lastPopAlignment: 'both',
      otherLine: [3, 4, 5, 6],
    });
    const dropped = decodeConnectFour('c4:2:p71:3,0,4,1,6,2,4,3,5');
    expect(dropped.otherLine).toBeUndefined();
    expect(dropped).toMatchObject({ result: 1, lastPopAlignment: null });
  });
});

describe('Pop Out replay and alignment', () => {
  test('popping a bottom disc can create a winning horizontal alignment', () => {
    const config = { mode: 'pop-out', board: '7x6', targetWins: 1 } as const;
    let game = newConnectFour(config);
    for (const col of [0, 3, 1, 4, 2, 5, 3, 6]) {
      const next = dropDisc(game, col);
      if (next === null) throw new Error('expected drop');
      game = next;
    }
    expect(game.result).toBe(2);
    let setup = newConnectFour(config);
    for (const col of [3, 0, 1, 2, 0, 1, 2, 6, 3, 6]) {
      const next = dropDisc(setup, col);
      if (next === null) throw new Error('expected drop');
      setup = next;
    }
    expect(setup.turn).toBe(1);
    expect(setup.board[3]).toBe(1);
    const beforePop = setup;
    const afterPop = popDisc(beforePop, 3);
    expect(afterPop).not.toBeNull();
    expect(afterPop?.board[3]).toBe(1);
  });

  test('replay and legal moves stay consistent for Pop Out', () => {
    let pos = 'c4:2:p71:';
    const actions: string[] = [];
    for (let turn = 0; turn < 12; turn++) {
      const legal = connectFourRules.legal(pos);
      expect(legal.length).toBeGreaterThan(0);
      const action =
        connectFourBots.choose(pos, 'medium', () => 0, null) ?? legal[0] ?? '';
      const played = connectFourRules.play(pos, action, '', actions);
      expect(played).not.toBeNull();
      if (played === null) break;
      actions.push(action);
      pos = played.position;
      expect(connectFourRules.replay(actions, actions.length)).toBe(pos);
      if (played.winner !== null) break;
    }
    expect(connectFourRules.replay(actions, 0)).toBe('c4:2:p71:');
  });
});

describe('Wide 8x7 and Connect 5 (9x7) boards', () => {
  test('8x7 board has 56 cells and wins with 4 in a row including column 8', () => {
    const config = { mode: 'classic', board: '8x7', targetWins: 1 } as const;
    let game = newConnectFour(config);
    expect(game.board).toHaveLength(56);
    for (const col of [4, 0, 5, 0, 6, 0, 7]) {
      const next = dropDisc(game, col);
      if (next === null) throw new Error('expected drop');
      game = next;
    }
    expect(game.result).toBe(1);
    expect(game.winning).toEqual([4, 5, 6, 7]);
    expect(decodeConnectFour(encodeConnectFour(game))).toEqual(game);
  });

  test('Connect 5 (9x7) requires five in a row and does not end on four', () => {
    const config = { mode: 'classic', board: '9x7-5', targetWins: 1 } as const;
    let game = newConnectFour(config);
    expect(game.board).toHaveLength(63);
    expect(game.connect).toBe(5);
    for (const col of [2, 0, 3, 0, 4, 0, 5]) {
      const next = dropDisc(game, col);
      if (next === null) throw new Error('expected drop');
      game = next;
    }
    expect(game.result).toBe(0);
    const fifth = dropDisc(dropDisc(game, 0) ?? game, 6);
    expect(fifth?.result).toBe(1);
    expect(fifth?.winning).toEqual([2, 3, 4, 5, 6]);
    const played = connectFourRules.play(
      encodeConnectFour(dropDisc(game, 0) ?? game),
      'c91:6',
      '',
      []
    );
    expect(played?.reason).toBe('five in a row');
  });
});

describe('Best-of-N match series', () => {
  test('Best of 3 tracks scores, resets the board, rotates first player, and finishes at 2 wins', () => {
    const config = { mode: 'classic', board: '7x6', targetWins: 2 } as const;
    let game = newConnectFour(config);
    for (const col of [0, 1, 0, 1, 0, 1, 0]) {
      const next = dropDisc(game, col);
      if (next === null) throw new Error('expected drop');
      game = next;
    }
    expect(game.result).toBe(0);
    expect(game.scores).toEqual([1, 0]);
    expect(game.round).toBe(2);
    expect(game.turn).toBe(2);
    expect(game.board.every((cell) => cell === 0)).toBe(true);

    for (const col of [6, 0, 6, 0, 6, 0, 6]) {
      const next = dropDisc(game, col);
      if (next === null) throw new Error('expected drop');
      game = next;
    }
    expect(game.result).toBe(0);
    expect(game.scores).toEqual([1, 1]);
    expect(game.round).toBe(3);
    expect(game.turn).toBe(1);

    for (const col of [3, 4, 3, 4, 3, 4, 3]) {
      const next = dropDisc(game, col);
      if (next === null) throw new Error('expected drop');
      game = next;
    }
    expect(game.result).toBe(1);
    expect(game.scores).toEqual([2, 1]);
    expect(game.winning).toEqual([3, 10, 17, 24]);
    expect(decodeConnectFour(encodeConnectFour(game))).toEqual(game);
  });

  test('variant bot completes legal games on Pop Out and Connect 5', () => {
    const config = { mode: 'pop-out', board: '8x7', targetWins: 1 } as const;
    let game = newConnectFour(config);
    for (let ply = 0; ply < 40 && game.result === 0; ply++) {
      const step = chooseConnectFourStep(game, 'hard', () => 0);
      expect(step).not.toBeNull();
      if (step === null) break;
      expect(legalSteps(game)).toContainEqual(step);
      const next = playStep(game, step);
      expect(next).not.toBeNull();
      if (next === null) break;
      game = next;
    }
    expect(decodeConnectFour(encodeConnectFour(game))).toEqual(game);
  });
});

test('a full Pop Out board stays live while the next player owns a bottom disc', () => {
  const draw = '611523561222603364514146102042630440033555';
  const position = 'c4:2:p71:' + [...draw].join(',');
  const game = decodeConnectFour(position);
  expect(game.result).toBe(0);
  const actions = legalSteps(game);
  expect(actions.length).toBeGreaterThan(0);
  expect(actions.every((step) => step.kind === 'pop')).toBe(true);
  const action = actions[0];
  if (!action) throw new Error('missing pop');
  expect(playStep(game, action)?.board.includes(0)).toBe(true);
});

test('variant bots prefer the central winning drop when either end wins a round', () => {
  const game = decodeConnectFour('c4:2:p72:1,6,2,6,3,5');
  for (const level of ['easy', 'medium', 'hard'] as const) {
    expect(chooseConnectFourStep(game, level, () => 0)).toEqual({
      kind: 'drop',
      column: 4,
    });
  }
  expect(chooseConnectFourStep(game, 'easy', () => 0.9)).toEqual({
    kind: 'drop',
    column: 0,
  });
});

test('even the easy bot avoids a pop that gives away a round before the series is decided', () => {
  const game = decodeConnectFour('c4:2:p72:0,3,1,6,2,6,3');
  const blunder = popDisc(game, 3);
  expect(blunder?.result).toBe(0);
  expect(blunder?.scores).toEqual([1, 0]);
  for (let i = 0; i < 20; i++)
    expect(chooseConnectFourStep(game, 'easy', () => i / 20)).not.toEqual({
      kind: 'pop',
      column: 3,
    });
});

test('a capped series reports a round limit without changing its position or draw result', () => {
  const classicDraw =
    '611523561222603364514146102042630440033555'.split('').join(',') + ',';
  const popDraw = '0,1,p0,p1,'.repeat(21);
  for (const [tag, round] of [
    ['p72', popDraw],
    ['c72', classicDraw],
  ] as const) {
    const position = 'c4:2:' + tag + ':' + round.repeat(7) + '2,0,3,0,6,6,4,0';
    const ended = connectFourRules.play(position, tag + ':1', '', []);
    expect(ended?.winner).toBe('draw');
    expect(ended?.reason).toBe('round limit');
    expect(ended?.position).toBe(position + ',1');
    expect(connectFourNoticeText.ending('round limit')).toBe(
      'Round limit reached. Series drawn.'
    );
  }
});
