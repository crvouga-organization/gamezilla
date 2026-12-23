import { describe, expect, test } from 'bun:test';
import {
  decodeConnectFour,
  dropDisc,
  legalColumns,
  newConnectFour,
  winningDrops,
} from '../src/connect-four';
import {
  bitboardFromGame,
  bitMoveWins,
  boardHasFour,
  playBitMove,
  undoBitMove,
} from '../src/connect-four-bitboard';
import {
  chooseConnectFourColumn,
  evaluateDrops,
} from '../src/connect-four-bot';
import {
  analyzeThreats,
  rowMatchesSideParity,
} from '../src/connect-four-parity';
import {
  matePliesFromScore,
  openingBookColumn,
} from '../src/connect-four-solver';

const from = (moves: string) => decodeConnectFour('c4:1:' + moves);

describe('bitboard integrity', () => {
  test('bitboard play/undo and win detection match array rules on every legal move', () => {
    const sequences = [
      '3324452163',
      '010101',
      '02206145153155231465',
      '634521130116035624',
    ];
    for (const seq of sequences) {
      const game = from(seq);
      const state = bitboardFromGame(game);
      const snap = {
        curLo: state.curLo,
        curHi: state.curHi,
        oppLo: state.oppLo,
        oppHi: state.oppHi,
        heights: [...state.heights],
        discs: state.discs,
        turn: state.turn,
      };
      for (const col of legalColumns(game)) {
        const expected = dropDisc(game, col);
        const row = state.heights[col] ?? 6;
        expect(bitMoveWins(state.curLo, state.curHi, col, row)).toBe(
          expected?.result === game.turn
        );
        const won = playBitMove(state, col);
        expect(won).toBe(expected?.result === game.turn);
        expect(boardHasFour(state.oppLo, state.oppHi)).toBe(won);
        undoBitMove(state, col);
        expect(state.curLo).toBe(snap.curLo);
        expect(state.curHi).toBe(snap.curHi);
        expect(state.oppLo).toBe(snap.oppLo);
        expect(state.oppHi).toBe(snap.oppHi);
        expect([...state.heights]).toEqual(snap.heights);
        expect(state.discs).toBe(snap.discs);
        expect(state.turn).toBe(snap.turn);
      }
    }
  });
});

describe('threat and odd-even parity analysis', () => {
  test('row parity distinguishes Red odd rows from Yellow even rows', () => {
    expect(rowMatchesSideParity(0, 1)).toBe(true);
    expect(rowMatchesSideParity(1, 1)).toBe(false);
    expect(rowMatchesSideParity(2, 1)).toBe(true);
    expect(rowMatchesSideParity(1, 2)).toBe(true);
    expect(rowMatchesSideParity(3, 2)).toBe(true);
    expect(rowMatchesSideParity(0, 2)).toBe(false);
  });

  test('detects forks, immediate threats, and support blunders accurately', () => {
    const forkPos = from('1121');
    const forkAnalysis = analyzeThreats(forkPos);
    expect(forkAnalysis.forkColumns).toContain(3);

    const supportPos = from('0100122');
    const supportAnalysis = analyzeThreats(supportPos);
    expect(supportAnalysis.supportBlunderColumns).toContain(3);

    const winPos = from('061626');
    const winAnalysis = analyzeThreats(winPos);
    expect(winAnalysis.immediateWins).toEqual([3]);
    expect(winAnalysis.opponentImmediateWins).toEqual([6]);
  });

  test('identifies dominant odd-row parity threats and stacked ladders', () => {
    const ladderPos = from('022061451531552314654');
    const ladderAnalysis = analyzeThreats(ladderPos);
    expect(ladderAnalysis.opponentThreats.length).toBeGreaterThanOrEqual(2);
    expect(ladderAnalysis.stackedOpponentColumns).toContain(3);
  });
});

describe('solver strength and mate distance', () => {
  test('opening book selects the provably optimal center column', () => {
    expect(openingBookColumn(newConnectFour())).toBe(3);
    expect(chooseConnectFourColumn(newConnectFour(), 'hard', () => 0)).toBe(3);
  });

  test.each([
    ['43355632', 4, 3],
    ['634521130116035624', 3, 3],
    ['02206145153155231465', 4, 3],
    ['032423611446', 2, 5],
    ['653024404551620112', 3, 5],
  ] as const)(
    'Hard bot solves forced multi-move win from %s in column %i',
    (setup, expectedColumn, expectedPlies) => {
      const game = from(setup);
      expect(chooseConnectFourColumn(game, 'hard', () => 0)).toBe(
        expectedColumn
      );
      const evals = evaluateDrops(game, 7);
      const best = evals[0];
      expect(best?.column).toBe(expectedColumn);
      expect(best?.forced).toBe('win');
      expect(best?.mateInPlies).toBe(expectedPlies);
    }
  );

  test('immediate win reports mateInPlies = 1 and immediate loss reports mateInPlies = 2', () => {
    const winNow = from('061626');
    const winEval = evaluateDrops(winNow, 5).find((e) => e.column === 3);
    expect(winEval?.forced).toBe('win');
    expect(winEval?.mateInPlies).toBe(1);
    expect(matePliesFromScore(winEval?.score ?? 0)).toBe(1);

    const loseAfterBlunder = from('06162');
    const blunderEval = evaluateDrops(loseAfterBlunder, 5).find(
      (e) => e.column === 5
    );
    expect(blunderEval?.forced).toBe('loss');
    expect(blunderEval?.mateInPlies).toBe(2);
  });

  test('Hard bot decisively beats Easy bot in deterministic play', () => {
    let game = newConnectFour();
    for (let ply = 0; ply < 42 && game.result === 0; ply++) {
      const col = chooseConnectFourColumn(
        game,
        game.turn === 1 ? 'hard' : 'easy',
        () => 0
      );
      expect(col).not.toBeNull();
      const next = dropDisc(game, col ?? 0);
      if (next === null) throw new Error('expected legal drop');
      game = next;
    }
    expect(game.result).toBe(1);
    expect(winningDrops(game)).toEqual([]);
  });
});
