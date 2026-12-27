import { afterEach, expect, test } from 'bun:test';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { frameProps, mountFrame } from './frame-fixture';
import { over, shown, stage } from './frame-place-fixture';

afterEach(cleanup);

test.each(['vs-human', 'vs-bot'] as const)(
  '%s shows the last position before revealing the result',
  (mode) => {
    const [finished, setFinished] = createSignal(false);
    const view = mountFrame(
      () => (finished() ? over() : frameProps()),
      390,
      mode
    );
    const board = stage();
    setFinished(true);
    flush();
    expect(stage()).toBe(board);
    expect(shown('game-result-close')).toBe(false);
    view.clock.advance(599);
    flush();
    expect(shown('game-result-close')).toBe(false);
    view.clock.advance(1);
    flush();
    if (mode === 'vs-human') {
      expect(shown('game-result-close')).toBe(true);
      fireEvent.click(screen.getByTestId('game-result-close'));
    } else {
      expect(shown('game-result-close')).toBe(false);
      expect(shown('play-bots-outcome')).toBe(true);
    }
    fireEvent.click(screen.getByTestId('game-show-result'));
    expect(shown('game-result-close')).toBe(true);
  }
);
