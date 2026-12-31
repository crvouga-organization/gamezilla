import { expect, test } from 'bun:test';
import {
  createMoveConfirmation,
  shouldConfirmMove,
} from '@product/turn-game-client/move-confirmation';
import { createRoot, createSignal, flush } from 'solid-js';

test('automatic follows the starting clock and either default can be overridden', () => {
  for (const clock of ['1+0', '3+2', '5+0', '10+0', '15+10', undefined]) {
    expect(shouldConfirmMove('slow', clock, 'live')).toBe(false);
    expect(shouldConfirmMove('always', clock, 'live')).toBe(true);
  }
  for (const clock of ['30+0', '30+20', '25+0']) {
    expect(shouldConfirmMove('slow', clock, 'live')).toBe(true);
    expect(shouldConfirmMove('never', clock, 'live')).toBe(false);
  }
  expect(shouldConfirmMove('slow', undefined, 'daily')).toBe(true);
  expect(shouldConfirmMove('never', undefined, 'daily')).toBe(false);
});

test('no action until confirmation, even after cancel, replacement or a stale press', () => {
  const { move, setTurn, sent, dispose } = createRoot((dispose) => {
    const sent: string[] = [];
    const [turn, setTurn] = createSignal<string | null>('first');
    const move = createMoveConfirmation(turn, (action) => sent.push(action));
    return { move, setTurn, sent, dispose };
  });
  try {
    move.preview('e2e4');
    flush();
    expect(move.pending()).toBe('e2e4');
    move.cancel();
    flush();
    expect(move.pending()).toBeNull();
    move.confirm();
    move.preview('d2d4');
    expect(sent).toEqual([]);
    move.confirm();
    move.confirm();
    expect(sent).toEqual(['d2d4']);
    move.preview('a7a8n');
    flush();
    setTurn(null);
    flush();
    expect(move.pending()).toBeNull();
    move.confirm();
    setTurn('second');
    flush();
    move.confirm();
    expect(sent).toEqual(['d2d4']);
  } finally {
    dispose();
  }
});
