import { afterEach, expect, test } from 'bun:test';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { cleanup, render } from '@solidjs/testing-library';
import { createComponent, flush } from 'solid-js';
import { useStudyComputer } from '../src/study-board';
import { MAX_PLIES, type TrainingSide } from '../src/study-book';
import { START, trace } from '../src/study-lines';

afterEach(cleanup);

function mount(
  position = START,
  side: TrainingSide = 'white',
  random = () => 0
) {
  const { clock, timers } = createHarnessClock();
  const games: ReturnType<typeof useStudyComputer>[] = [];
  const view = render(() =>
    createComponent(ClockProvider, {
      clock,
      timers,
      get children() {
        games.push(useStudyComputer({ position, side, level: 'easy' }, random));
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
      '8/8/8/' + rank + '/8/6N1/7P/k6K w - h6 0 9'
    );
    for (const move of ['g3f5', 'f5g3', 'g3f5', 'f5g3']) {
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
  const { game, play, advance } = mount('8/8/8/8/8/3R4/7P/k5K1 w - - 0 1');
  const path =
    'd3 e3 f3 g3 g4 f4 e4 d4 d5 e5 f5 g5 g6 f6 e6 d6 d7 e7 f7 g7 g8 f8 e8 d8'.split(
      ' '
    );
  for (let turn = 0; turn < MAX_PLIES / 2; turn++) {
    const i = turn % (path.length + 1);
    const rank = 2 + Math.floor(turn / (path.length + 1));
    if (i === path.length) play('h' + rank + 'h' + (rank + 1));
    else play(`${path[i]}${path[(i + 1) % path.length]}`);
    advance();
  }
  expect(game.moves()).toHaveLength(MAX_PLIES);
  expect(game.outcome()).toBe('limit');
  expect(game.interactive()).toBe(false);
  game.undo();
  flush();
  expect(game.interactive()).toBe(true);
});
