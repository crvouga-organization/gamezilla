import { expect, test } from 'bun:test';
import { present } from '@pkgs/assert-root-shared-ts/present';
import {
  type ConnectFour,
  decodeConnectFour,
  dropDisc,
  legalColumns,
  playStep,
  winningDrops,
} from '../src/connect-four';
import {
  defendingColumn,
  defenseTrial,
  directDefense,
  forceWin,
  practiceStart,
} from '../src/connect-four-practice';

const from = (moves: string) => decodeConnectFour('c4:1:' + moves);
const draw = '611523561222603364514146102042630440033555';

function children(game: ConnectFour) {
  return legalColumns(game).map((c) =>
    present(dropDisc(game, c), 'legal move')
  );
}
const won = (game: ConnectFour) => game.result === 1 || game.result === 2;
function oneMoreTurn(finish: (g: ConnectFour) => boolean) {
  return (attack: ConnectFour) =>
    won(attack) ||
    (!attack.result &&
      children(attack).every(
        (reply) => !reply.result && children(reply).some(finish)
      ));
}
const withinTwo = oneMoreTurn(won);
const withinThree = oneMoreTurn(withinTwo);
test.each([
  ['43355632', 2, 4],
  ['61055153244632', 2, 5],
  ['6556140431151551601440400456606233', 3, 3],
  ['634521130116035624', 2, 3],
  ['02206145153155231465', 2, 4],
  ['032423611446', 3, 2],
  ['653024404551620112', 3, 3],
] as const)(
  'only one opening forces the shortest win from %s',
  (setup, limit, column) => {
    const game = from(setup);
    const solutions = (n: number) =>
      children(game)
        .filter(n === 1 ? won : n === 2 ? withinTwo : withinThree)
        .map((child) => child.moves.at(-1));
    expect(solutions(limit - 1)).toEqual([]);
    expect(solutions(limit)).toEqual([column]);
    for (const attack of children(game)) {
      const reply = defendingColumn(attack, limit === 2 ? 1 : 2);
      if (attack.moves.at(-1) === column) {
        expect(reply).toBeNull();
        continue;
      }
      const next = present(
        dropDisc(attack, present(reply, 'missing refutation')),
        'illegal refutation'
      );
      expect(children(next).some(limit === 2 ? won : withinTwo)).toBe(false);
    }
    expect(legalColumns(game).filter((c) => forceWin(game, c, limit))).toEqual([
      column,
    ]);
  }
);
test('full columns, a final draw, an opponent win and moves after a win cannot solve a challenge', () => {
  expect(forceWin(from('000000'), 0, 3)).toBeNull();
  expect(forceWin(from(draw.slice(0, -1)), 5, 3)).toBeNull();
  expect(forceWin(from('06162'), 5, 2)).toBeNull();
  const win = from('0616253');
  expect(forceWin(from('061625'), 3, 1)).toEqual(win);
  expect(forceWin(win, 0, 3)).toBeNull();
  expect(winningDrops(win)).toEqual([]);
});
test('practice rewinds the last avoidable loss or missed win and keeps unfinished positions intact', () => {
  const selected = from('0616');
  expect(practiceStart(selected)).toBe(selected);
  expect(practiceStart(from('0616253'))).toEqual(from('06162'));
  expect(practiceStart(from('06162646'))).toEqual(from('061626'));
  const finished = from(draw);
  expect(finished.result).toBe(3);
  const retry = practiceStart(finished);
  expect(retry.result).toBe(0);
  expect(finished.moves.slice(0, retry.moves.length)).toEqual([...retry.moves]);
});
test('threats match playing the legal drops for either side throughout a full rack', () => {
  for (let i = 0; i < draw.length; i++) {
    const game = from(draw.slice(0, i));
    for (const turn of [1, 2] as const) {
      expect(winningDrops(game, turn)).toEqual(
        children({ ...game, turn })
          .filter((g) => g.result === turn)
          .map((g) => present(g.moves.at(-1), 'last drop'))
      );
    }
  }
});

test('practice rewinds the losing pop itself or the missed defense against a winning pop', () => {
  const exposed = 'c4:2:p71:0,3,1,6,2,6,3';
  const lost = decodeConnectFour(exposed + ',p3');
  expect(lost.result).toBe(1);
  expect(practiceStart(lost)).toEqual(decodeConnectFour(exposed));
  const threat = 'c4:2:p71:2,0,0,1,1,4,3,3,3,5,2';
  expect(practiceStart(decodeConnectFour(threat + ',6,p3'))).toEqual(
    decodeConnectFour(threat)
  );
});

test('practice keeps earlier rounds and finds a missed block on the larger rack', () => {
  const before = decodeConnectFour('c4:2:c82:0,1,0,1,0,1,0,1,0,1,0,1,0');
  const final = decodeConnectFour('c4:2:c82:0,1,0,1,0,1,0,1,0,1,0,1,0,2,0');
  expect(final.result).toBe(1);
  expect(practiceStart(final)).toEqual(before);
  expect(before.scores).toEqual([1, 0]);
});

import { encodeStepToken } from '../src/connect-four-steps';
import { evaluateVariantSteps } from '../src/connect-four-variant-bot';
import {
  legalSteps,
  winningSetups,
  winningSteps,
} from '../src/connect-four-variants';

test.each([
  ['c4:1:43355632', ['4']],
  ['c4:2:c81:2,0,3,0', ['4']],
  ['c4:2:c91:2,8,3,8,4,8', ['1', '5']],
  ['c4:2:p71:4,0,0,1,1,0,3,1,0,1,4,4,0,4,1,3,5,2,4,6,3,3,4,1,0,2,5', ['p1']],
  ['c4:2:p71:2,0,3,0,6,0', []],
  ['c4:2:c82:2,0,3,0,6,0', []],
] as const)(
  'checks all legal replies and finishes for %s',
  (position, expected) => {
    const game = decodeConnectFour(position);
    expect(winningSteps(game)).toEqual([]);
    const wins = (next: ConnectFour) =>
      next.result === game.turn || next.scores[game.turn === 1 ? 0 : 1] > 0;
    const canFinish = (next: ConnectFour) =>
      legalSteps(next).some((finish) =>
        wins(present(playStep(next, finish), 'finish'))
      );
    const proven = legalSteps(game).filter((step) => {
      const attack = present(playStep(game, step), 'attack');
      const replies = legalSteps(attack);
      return (
        attack.round === game.round &&
        replies.length > 0 &&
        replies.every((reply) => {
          const next = present(playStep(attack, reply), 'reply');
          return wins(next) || (next.round === game.round && canFinish(next));
        })
      );
    });
    expect(proven.map(encodeStepToken)).toEqual([...expected]);
    expect(winningSetups(game)).toEqual(proven);
    expect(
      evaluateVariantSteps(game)
        .filter((choice) => choice.forced === 'win' && choice.mateInPlies === 3)
        .map(encodeStepToken)
        .sort()
    ).toEqual([...expected]);
  }
);

test('practice rewinds a forced finish to the move that made it possible', () => {
  expect(
    practiceStart(decodeConnectFour('c4:2:c91:2,8,3,8,4,8,1,0,5'))
  ).toEqual(decodeConnectFour('c4:2:c91:2,8,3,8,4,8'));
});

test('a Pop Out draw on the reply prevents a forced finish', () => {
  const repeat = '0,1,p0,p1,'.repeat(19);
  const game = decodeConnectFour('c4:2:p71:' + repeat + '2,0,3,0,6,6');
  const early = decodeConnectFour('c4:2:p71:2,0,3,0,6,6');
  expect(early.board).toEqual(game.board);
  expect(winningSetups(early).map(encodeStepToken)).toEqual(['4']);
  expect(game.roundMoves).toBe(82);
  expect(winningSetups(game)).toEqual([]);
});

test('last-round drops, pops and two-turn attacks must clinch the series', () => {
  const drawRound = '0,1,p0,p1,'.repeat(21);
  const tied = 'c4:2:p72:' + drawRound.repeat(7);
  const ahead =
    'c4:2:p72:' + drawRound + '0,1,0,1,0,1,0,' + drawRound.repeat(5);
  for (const [prefix, claim] of [
    [tied, false],
    [ahead, true],
  ] as const) {
    const setup = prefix + '2,0,3,0,6,6';
    const game = decodeConnectFour(setup);
    expect(game.round).toBe(8);
    expect(winningSetups(game).map(encodeStepToken)).toEqual(
      claim ? ['4'] : []
    );
    const move = evaluateVariantSteps(game).find(
      (step) => encodeStepToken(step) === '4'
    );
    expect(move?.forced).toBe(claim ? 'win' : null);
    for (const [before, action] of [
      [setup + ',4,0', '1'],
      [prefix + '2,0,0,1,1,4,3,3,3,5,2,6', 'p3'],
    ] as const) {
      const end = decodeConnectFour(before + ',' + action);
      expect(end.result).toBe(claim ? 2 : 3);
      expect(
        winningSteps(decodeConnectFour(before))
          .map(encodeStepToken)
          .includes(action)
      ).toBe(claim);
    }
  }
});

test('the crossing fork wins vertically or diagonally depending on which column Yellow covers', () => {
  const start = from('61055153244632');
  const attack = present(dropDisc(start, 5), 'attack');
  expect(winningDrops(attack, 1)).toEqual([4, 5]);
  for (const [block, finish, line] of [
    [4, 5, [12, 19, 26, 33]],
    [5, 4, [2, 10, 18, 26]],
  ] as const) {
    const reply = present(dropDisc(attack, block), 'block');
    const win = present(dropDisc(reply, finish), 'finish');
    expect(win.result).toBe(1);
    expect(win.winning).toEqual(line);
  }
});

test('a single defensive drop stops the winning reply on every board, mode and series length', () => {
  for (const board of ['7', '8', '9']) {
    const moves = board === '9' ? '0818273' : '06162';
    const target = board === '9' ? 4 : 3;
    for (const mode of ['c', 'p']) {
      for (const wins of [1, 2, 3]) {
        const tag = `${mode + board}${wins}`;
        const game =
          tag === 'c71'
            ? from(moves)
            : decodeConnectFour(
                'c4:2:' + tag + ':' + Array.from(moves).join(',')
              );
        const answer = { kind: 'drop', column: target } as const;
        const danger = present(directDefense(game), tag);
        expect(danger.first).toEqual(answer);
        expect(danger.defenses).toEqual([answer]);
        expect(defensesByReplay(game)).toEqual([answer]);
      }
    }
  }
});

function defensesByReplay(game: ConnectFour) {
  const opponent = game.turn === 1 ? 2 : 1;
  const seat = opponent === 1 ? 0 : 1;
  const lost = (next: ConnectFour) =>
    next.result === opponent ||
    (next.result === 0 && next.scores[seat] > game.scores[seat]);
  return legalSteps(game).filter((move) => {
    const next = present(playStep(game, move), 'move');
    if (lost(next)) return false;
    if (next.round !== game.round) return true;
    return !legalSteps(next).some((reply) =>
      lost(present(playStep(next, reply), 'reply'))
    );
  });
}

test('a defensive pop can stop a winning pop elsewhere, while an open fork has no defense', () => {
  for (const tag of ['p71', 'p82', 'p73']) {
    const game = decodeConnectFour('c4:2:' + tag + ':2,0,0,1,1,4,3,3,3,5,2');
    const danger = present(directDefense(game), tag);
    expect(danger.first).toEqual({ kind: 'pop', column: 3 });
    expect(danger.defenses.map(encodeStepToken)).toEqual(['p0', 'p1']);
    expect(danger.defenses).toEqual(defensesByReplay(game));
  }
  const fork = from('16263');
  expect(directDefense(fork)?.defenses).toEqual([]);
  expect(defensesByReplay(fork)).toEqual([]);
  expect(directDefense(from('061626'))).toBeNull();
  expect(directDefense(from('0616253'))).toBeNull();
  expect(directDefense(from('0616'))).toBeNull();
});

test('the move limit can save a round, and a final round draw is never a winning threat', () => {
  const prefix = '0,1,p0,p1,';
  const late = decodeConnectFour(
    'c4:2:p72:' + prefix.repeat(19) + '0,6,1,6,2,5,6'
  );
  expect(late.roundMoves).toBe(83);
  const saved = present(directDefense(late), 'late defense');
  expect(saved.defenses).toEqual(defensesByReplay(late));
  expect(saved.defenses.length).toBeGreaterThan(1);
  const final = decodeConnectFour(
    'c4:2:p72:' + prefix.repeat(147) + '0,6,1,6,2'
  );
  expect(final.round).toBe(8);
  expect(directDefense(final)).toBeNull();
});

test('a losing pop that starts a new round has no opponent reply', () => {
  const game = decodeConnectFour('c4:2:p72:0,3,1,6,2,6,3');
  expect(game.turn).toBe(2);
  expect(defenseTrial(game, { kind: 'pop', column: 0 })).toBeNull();
  const loss = present(defenseTrial(game, { kind: 'pop', column: 3 }), 'pop');
  expect(loss.next.result).toBe(0);
  expect(loss.next.round).toBe(2);
  expect(loss.next.scores).toEqual([1, 0]);
  expect(loss.safe).toBe(false);
  expect(loss.replies).toEqual([]);
});
