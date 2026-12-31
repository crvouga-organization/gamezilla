import { describe, expect, it, spyOn } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { AudioPlaybackProvider } from '@platform/sounds-client/contexts';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import {
  chessBoardProbeTestId,
  chessBoardSquareTestId,
  DEFAULT_CHESS_BOARD_TEST_ID,
} from '@product/chess-board-core-shared/probe';
import { screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { ChessBoard } from '../src/chess-board';
import { useBoardPx } from '../src/chess-board-controller';

import { noopAudio } from './board-fixture';

function stubResizeObserver(): {
  readonly observed: () => boolean;
  readonly restore: () => void;
} {
  const had = typeof globalThis.ResizeObserver === 'function';
  const previous = globalThis.ResizeObserver;
  let seen = false;
  globalThis.ResizeObserver = class {
    constructor() {
      seen = true;
    }
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  };
  return {
    observed: () => seen,
    restore: () => {
      if (had) globalThis.ResizeObserver = previous;
      else Reflect.deleteProperty(globalThis, 'ResizeObserver');
    },
  };
}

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
});

it('useBoardPx batches initial responsive board width reads into settleBeforePaint instead of forcing layout inside createEffect', async () => {
  const observer = stubResizeObserver();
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
  const readHost = () => host;
  const noFixedSize = () => undefined;
  try {
    let readPx: (() => number) | undefined;
    renderWithI18n(() => {
      readPx = useBoardPx(readHost, noFixedSize);
      return <div />;
    });
    flush();
    expect(offsetReads).toBe(0);
    expect(rectSpy).not.toHaveBeenCalled();
    expect(observer.observed()).toBe(true);
    await Promise.resolve();
    expect(offsetReads).toBe(1);
    expect(readPx?.()).toBe(320);
  } finally {
    rectSpy.mockRestore();
    host.remove();
    observer.restore();
  }
});
