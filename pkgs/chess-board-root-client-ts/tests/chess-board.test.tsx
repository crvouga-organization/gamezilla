import { describe, expect, it, spyOn } from 'bun:test';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import {
  chessBoardProbeTestId,
  chessBoardSquareTestId,
  DEFAULT_CHESS_BOARD_TEST_ID,
} from '@pkgs/chess-board-core-shared-ts/probe';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { AudioPlaybackProvider } from '@pkgs/sounds-client-ts/solid';
import { ThemeProvider } from '@pkgs/ui-root-client-ts/theme-context';
import { screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { ChessBoard } from '../src/chess-board';
import { useBoardPx } from '../src/chess-board-controller';

import { noopAudio } from './board-fixture';

describe('ChessBoard', () => {
  it('mounts squares and a probe', () => {
    const { clock, timers } = createHarnessClock();
    renderWithI18n(() => (
      <ClockProvider clock={clock} timers={timers}>
        <ThemeProvider>
          <AudioPlaybackProvider value={noopAudio()}>
            <ChessBoard size={320} animations={false} />
          </AudioPlaybackProvider>
        </ThemeProvider>
      </ClockProvider>
    ));
    expect(
      screen.getByTestId(
        chessBoardSquareTestId(DEFAULT_CHESS_BOARD_TEST_ID, 'e2')
      )
    ).toBeTruthy();
    expect(
      screen.getByTestId(chessBoardProbeTestId(DEFAULT_CHESS_BOARD_TEST_ID))
    ).toBeTruthy();
  });

  it('defers responsive board width reads to ResizeObserver instead of forcing layout on mount', () => {
    const hadResizeObserver = typeof globalThis.ResizeObserver === 'function';
    const previousResizeObserver = globalThis.ResizeObserver;
    let observedCallback: ResizeObserverCallback | undefined;
    globalThis.ResizeObserver = class {
      constructor(cb: ResizeObserverCallback) {
        observedCallback = cb;
      }
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    };
    const host = document.createElement('div');
    document.body.appendChild(host);
    let offsetReads = 0;
    Object.defineProperty(host, 'offsetWidth', {
      configurable: true,
      get: () => {
        offsetReads += 1;
        return 320;
      },
    });
    const rectSpy = spyOn(host, 'getBoundingClientRect');
    const noFixedSize = () => undefined;
    try {
      const [node] = createSignal<HTMLElement | undefined>(host);
      let readPx: (() => number) | undefined;
      renderWithI18n(() => {
        readPx = useBoardPx(node, noFixedSize);
        return <div />;
      });
      flush();
      expect(offsetReads).toBe(0);
      expect(rectSpy).not.toHaveBeenCalled();
      expect(observedCallback).toBeDefined();
      expect(readPx?.()).toBe(0);
    } finally {
      rectSpy.mockRestore();
      host.remove();
      if (hadResizeObserver) {
        globalThis.ResizeObserver = previousResizeObserver;
      } else {
        Reflect.deleteProperty(globalThis, 'ResizeObserver');
      }
    }
  });
});
