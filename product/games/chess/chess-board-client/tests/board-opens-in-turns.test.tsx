import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider, type FramePort } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { AudioPlaybackProvider } from '@platform/sounds-client/contexts';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { ChessBoard } from '../src/chess-board';
import { preloadMatchPosition } from '../src/match';
import { noopAudio } from './board-fixture';

function openingBoard() {
  const { clock, timers } = createHarnessClock();
  const waiting = new Map<number, (at: number) => void>();
  let next = 0;
  const frame: FramePort = {
    synchronizedWithPaint: true,
    request: (run) => {
      next += 1;
      waiting.set(next, run);
      return next;
    },
    cancel: (handle) => {
      waiting.delete(handle);
    },
  };
  const mounted = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers} frame={frame}>
      <ThemeProvider>
        <AudioPlaybackProvider value={noopAudio()}>
          <ChessBoard size={320} showGuidance interactive matchInput />
        </AudioPlaybackProvider>
      </ThemeProvider>
    </ClockProvider>
  ));
  return {
    pieces: () => mounted.container.querySelectorAll('[data-piece-square]'),
    paint: (): void => {
      const due = [...waiting.values()];
      waiting.clear();
      for (const run of due) run(0);
      clock.advance(0);
      flush();
    },
    close: mounted.unmount,
  };
}

const commandBox = () =>
  screen.queryByRole('textbox', { name: 'Chess move or command' });
const keyboardHelp = () =>
  screen.queryByRole('button', { name: 'Keyboard controls' });

// regression: chess-board-opens-in-one-long-frame
test('the pieces are on the board one paint before the typed-move box and keyboard help', () => {
  const board = openingBoard();
  expect(board.pieces()).toHaveLength(32);
  expect(commandBox()).toBeNull();
  expect(keyboardHelp()).toBeNull();
  board.paint();
  expect(commandBox()).toBeTruthy();
  expect(keyboardHelp()).toBeTruthy();
  expect(board.pieces()).toHaveLength(32);
  board.close();
});

test('downloading the board opens each picture the pieces will show, once', async () => {
  const opened: string[] = [];
  const Picture = globalThis.Image;
  globalThis.Image = class extends Picture {
    override set src(address: string) {
      opened.push(address);
    }
    override get src(): string {
      return '';
    }
  };
  try {
    await preloadMatchPosition();
    await preloadMatchPosition();
  } finally {
    globalThis.Image = Picture;
  }
  const board = openingBoard();
  const shown = new Set(
    [...board.pieces()].map((piece) =>
      piece instanceof HTMLElement ? piece.style.backgroundImage : ''
    )
  );
  expect(new Set(opened.map((address) => `url("${address}")`))).toEqual(shown);
  expect(opened).toHaveLength(12);
  board.close();
});
