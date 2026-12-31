import { afterEach, expect, test } from 'bun:test';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { cleanup, render } from '@solidjs/testing-library';
import { createComponent, flush } from 'solid-js';
import { MAX_PLIES, type TrainingSide } from '../src/study-book';
import { type ComputerGame, useStudyComputer } from '../src/study-computer';
import { firstSide, START, trace } from '../src/study-lines';

afterEach(cleanup);

test('a study reads the same first side with repeated FEN separators', () => {
  expect(firstSide('4k3/8/8/8/8/8/4R3/4K3  b - - 0 1')).toBe('black');
  expect(firstSide(START)).toBe('white');
});

function mount(
  position = START,
  side: TrainingSide = 'white',
  random = () => 0,
  options: Pick<ComputerGame, 'history' | 'variant'> = {}
) {
  const { clock, timers } = createHarnessClock();
  const games: ReturnType<typeof useStudyComputer>[] = [];
  const view = render(() =>
    createComponent(ClockProvider, {
      clock,
      timers,
      get children() {
        games.push(
          useStudyComputer(
            { position, side, level: 'first', opponent: 'ellis', ...options },
            random
          )
        );
        return null;
      },
    })
  );
  const game = games[0];
  if (!game) throw new Error('Missing computer game');
  const play = (uci: string) => {
    game.attempt(uci);
    flush();
  };
  const advance = (ms = 340) => {
    clock.advance(ms);
    flush();
  };
  return { game, play, advance, clock, close: view.unmount };
}

test('illegal moves are ignored and undo cancels pending replies or removes the last pair', () => {
  const { game, play, advance, clock } = mount();
  expect(game.interactive()).toBe(true);
  play('e2e5');
  expect(game.fen()).toBe(START);
  expect(game.canUndo()).toBe(false);
  play('e2e4');
  expect(game.waiting()).toBe(true);
  expect(game.interactive()).toBe(false);
  play('e7e5');
  advance(339);
  expect(game.moves()).toEqual(trace(START, ['e2e4']));
  game.undo();
  flush();
  expect(clock.pendingOneShotCount()).toBe(0);
  expect(game.revision()).toBe(1);
  play('d2d4');
  advance(1);
  expect(game.moves()).toHaveLength(1);
  advance(339);
  expect(game.moves()).toHaveLength(2);
  expect(game.interactive()).toBe(true);
  game.undo();
  flush();
  expect(game.moves()).toEqual([]);
  expect(game.fen()).toBe(START);
  expect(game.revision()).toBe(2);
});

test('playing Black preserves the opening reply on undo and reset restarts its timer', () => {
  const { game, play, advance, clock, close } = mount(START, 'black');
  expect(game.waiting()).toBe(true);
  expect(game.canUndo()).toBe(false);
  advance(300);
  game.reset();
  flush();
  advance(40);
  expect(game.moves()).toEqual([]);
  advance(300);
  const opening = game.moves();
  expect(opening).toHaveLength(1);
  expect(game.canUndo()).toBe(false);
  play('e7e5');
  advance();
  expect(game.moves()).toHaveLength(3);
  game.undo();
  flush();
  expect(game.moves()).toEqual(opening);
  expect(game.interactive()).toBe(true);
  play('d7d5');
  expect(clock.pendingOneShotCount()).toBe(1);
  close();
  expect(clock.pendingOneShotCount()).toBe(0);
});

test('a failed opening reply is retried only on request', () => {
  let unavailable = true;
  const { game, advance, play } = mount(START, 'black', () => {
    if (unavailable) throw new Error('bot unavailable');
    return 0;
  });
  advance();
  expect(game.failed()).toBe(true);
  expect(game.waiting()).toBe(false);
  expect(game.interactive()).toBe(false);
  unavailable = false;
  play('e2e4');
  advance();
  expect(game.moves()).toEqual([]);
  game.retry();
  flush();
  expect(game.waiting()).toBe(true);
  advance();
  expect(game.moves()).toHaveLength(1);
  expect(game.failed()).toBe(false);
  expect(game.interactive()).toBe(true);
});

const mate = 'rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq g3 0 2';

test.each(['white', 'black'] as const)(
  'custom Black-to-move mate as %s stops play',
  (side) => {
    const { game, play, advance, clock } = mount(mate, side);
    if (side === 'black') play('d8h4');
    else advance();
    expect(game.outcome()).toBe('black');
    expect(game.waiting()).toBe(false);
    expect(game.interactive()).toBe(false);
    expect(game.canUndo()).toBe(side === 'black');
    expect(game.moves()).toEqual(trace(mate, ['d8h4']));
    expect(clock.pendingOneShotCount()).toBe(0);
  }
);

test.each([
  ['stalemate', '7k/4Q3/6K1/8/8/8/8/8 w - - 0 1', 'e7f7'],
  ['draw', '7k/8/8/8/8/8/8/KR6 w - - 99 50', 'b1b2'],
] as const)('undo restores play after %s', (outcome, fen, move) => {
  const { game, clock, play } = mount(fen);
  play(move);
  expect(game.outcome()).toBe(outcome);
  expect(clock.pendingOneShotCount()).toBe(0);
  game.undo();
  flush();
  expect(game.fen()).toBe(fen);
  expect(game.outcome()).toBeNull();
  expect(game.interactive()).toBe(true);
});

test.each([
  ['stalemate', '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1'],
  ['white', '7k/6Q1/6K1/8/8/8/8/8 b - - 0 1'],
  ['draw', '7k/8/6K1/8/8/8/8/8 b - - 0 1'],
  ['draw', '7k/8/6K1/8/8/8/8/R7 b - - 100 51'],
] as const)(
  'a terminal %s never asks the computer for a move',
  (outcome, fen) => {
    const { game, clock } = mount(fen);
    expect(game.outcome()).toBe(outcome);
    expect(game.waiting()).toBe(false);
    expect(game.interactive()).toBe(false);
    expect(clock.pendingOneShotCount()).toBe(0);
  }
);

test.each([
  ['7p', 'repetition'],
  ['6Pp', null],
] as const)(
  'repetition counts the original position only with identical capture rights (%s)',
  (rank, outcome) => {
    const { game, play, advance } = mount(
      '8/8/1R6/' + rank + '/8/4B3/7R/k6K w - h6 0 9'
    );
    for (const move of ['b6a6', 'a6b6', 'b6a6', 'a6b6']) {
      play(move);
      advance();
    }
    expect(game.moves()).toHaveLength(8);
    expect(game.outcome()).toBe(outcome);
    game.undo();
    flush();
    expect(game.moves()).toHaveLength(6);
    expect(game.outcome()).toBeNull();
    expect(game.interactive()).toBe(true);
  }
);

test('a long unrated game stops at the study replay limit', () => {
  const { game, play, advance } = mount('8/8/8/8/8/3R4/N2R3P/k5K1 w - - 0 1');
  const path =
    'd3 e3 f3 g3 g4 f4 e4 d4 d5 e5 f5 g5 g6 f6 e6 d6 d7 e7 f7 g7 g8 f8 e8 d8'.split(
      ' '
    );
  let rook = 0;
  let rank = 2;
  for (let turn = 0; turn < MAX_PLIES / 2; turn++) {
    if (turn % 48 === 47) {
      play('h' + rank + 'h' + (rank + 1));
      rank++;
    } else {
      const next = (rook + 1) % path.length;
      play(`${path[rook]}${path[next]}`);
      rook = next;
    }
    advance();
  }
  expect(game.moves()).toHaveLength(MAX_PLIES);
  expect(game.outcome()).toBe('limit');
  expect(game.interactive()).toBe(false);
  game.undo();
  flush();
  expect(game.interactive()).toBe(true);
});

test('Chess960 takebacks cancel a pending reply or undo both castles', () => {
  const { game, play, advance } = mount(
    'bqnnrkrb/pppppppp/8/8/8/8/PPPPPPPP/BQNNRKRB w GEge - 0 1',
    'white',
    undefined,
    { variant: 'Chess960' }
  );
  play('f1g1');
  expect(game.waiting()).toBe(true);
  play('a7a6');
  game.undo();
  advance();
  expect(game.moves()).toHaveLength(0);
  play('f1g1');
  advance();
  expect(game.moves().map((move) => move.uci)).toEqual(['f1g1', 'f8g8']);
  game.undo();
  flush();
  expect(game.moves()).toHaveLength(0);
  expect(game.canUndo()).toBe(false);
});

test('the hill bot enters the center with bare kings and stops at a win', () => {
  const { game, play, advance } = mount(
    '8/8/4k3/8/8/8/8/K7 w - - 0 1',
    'white',
    undefined,
    { variant: 'King of the Hill' }
  );
  play('a1a2');
  advance();
  expect(game.outcome()).toBe('b');
  expect(game.interactive()).toBe(false);
  game.undo();
  flush();
  expect(game.outcome()).toBeNull();
});

test('three-check continues with king and bishop when no check is available', () => {
  const { game, advance } = mount(
    '7k/8/8/8/8/8/8/KB6 w - - 0 1',
    'black',
    undefined,
    { variant: 'Three-check' }
  );
  advance();
  expect(game.moves()).toHaveLength(1);
  expect(game.interactive()).toBe(true);
});

test('three-check bot prioritizes a checking continuation', () => {
  const { game, play, advance } = mount(
    '7k/8/8/8/8/8/6r1/K7 w - - 0 1',
    'white',
    undefined,
    { variant: 'Three-check' }
  );
  play('a1b1');
  advance();
  expect(game.variantState()?.checks.b).toBe(1);
});

test('inviting a bot mid-line keeps the entry position on rewind and respects repetition', () => {
  const history = trace(START, [
    'g1f3',
    'g8f6',
    'f3g1',
    'f6g8',
    'g1f3',
    'g8f6',
    'f3g1',
  ]);
  const { game, play, advance } = mount(START, 'black', undefined, { history });
  play('f6g8');
  expect(game.outcome()).toBe('repetition');
  advance();
  expect(game.moves()).toHaveLength(8);
  game.reset();
  flush();
  expect(game.moves()).toEqual(history);
  expect(game.interactive()).toBe(true);
});

test('standard opening repertoires leave the player on move across takeback', () => {
  const { game, play, advance } = mount();
  for (const [opening, response] of [
    ['e2e4', 'e7e5'],
    ['d2d4', 'd7d5'],
    ['e2e4', 'c7c5'],
    ['d2d4', 'g8f6'],
  ] as const) {
    if (response === 'c7c5') game.switchStyle();
    play(opening);
    advance();
    expect(game.moves().map((move) => move.uci)).toEqual([opening, response]);
    expect(game.interactive()).toBe(true);
    game.undo();
    flush();
  }
});
