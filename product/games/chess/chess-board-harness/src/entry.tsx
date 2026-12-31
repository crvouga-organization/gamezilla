// @io-wall-ok clock timers
import { setupI18n } from '@lingui/core';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import { AudioPlaybackProvider } from '@platform/sounds-client/contexts';
import {
  BoardScenario,
  createWallMotionEnvironment,
} from '@product/chess-board-client/testing';
import {
  mountBoardSubject,
  openBoardDocument,
} from '@product/chess-board-client/testing/browser';
import type { ChessBoardProps } from '@product/chess-board-client/testing/evidence';
import type { Square } from '@product/chess-board-core-shared/types';
import { createRoot, createSignal, Show } from 'solid-js';
import { ChessBoardBenchPage } from './chess-board-bench-page';
import { INITIAL } from './positions';
import { createRecordingAudio } from './recording-audio';

const [config, setConfig] = createRoot(() =>
  createSignal<ChessBoardProps>({
    fen: INITIAL,
    size: 320,
    sound: false,
    highlightLastMove: false,
  })
);
const { clock, timers } = createHarnessClock();
const audio = createRecordingAudio();
const i18n = setupI18n({ locale: 'en', messages: { en: {} } });
const { root, reducedMotion, parent } = openBoardDocument();
const [lowEnd, setLowEnd] = createRoot(() => createSignal(false));
function exampleMotion() {
  const native = createWallMotionEnvironment();
  return {
    ...native,
    get lowEnd() {
      return lowEnd();
    },
  };
}
const frame = {
  synchronizedWithPaint: true,
  request: (callback: FrameRequestCallback) => requestAnimationFrame(callback),
  cancel: (handle: number) => cancelAnimationFrame(handle),
};

function mount(container: HTMLElement, benchmark = false) {
  return mountBoardSubject(
    () => (
      <I18nProvider i18n={i18n}>
        <ClockProvider clock={clock} timers={timers} frame={frame}>
          <AudioPlaybackProvider value={audio.port}>
            <Show
              when={benchmark}
              fallback={
                <BoardScenario
                  kind="browser"
                  motion={exampleMotion()}
                  config={config}
                />
              }
            >
              <BoardScenario
                kind="benchmark"
                motion={exampleMotion()}
                sample={() => <ChessBoardBenchPage />}
              />
            </Show>
          </AudioPlaybackProvider>
        </ClockProvider>
      </I18nProvider>
    ),
    container
  );
}
function createBoardSlot(container: HTMLElement) {
  let dispose = mount(container);
  return {
    unmount() {
      dispose();
    },
    mountBoard(benchmark = false) {
      dispose = mount(container, benchmark);
    },
  };
}
const boardSlot = createBoardSlot(root);

function host(): HTMLElement {
  const board = document.querySelector<HTMLElement>(
    '[data-testid="browser-board"]'
  );
  if (board === null) throw new Error('Board did not mount');
  return board;
}
function tap(square: Square): void {
  const button = host().querySelector<HTMLElement>(`[data-square="${square}"]`);
  if (button === null) throw new Error(`Missing square ${square}`);
  const box = button.getBoundingClientRect();
  tapAt(box.left + box.width / 2, box.top + box.height / 2);
}

function tapAt(clientX: number, clientY: number): void {
  const board = host();
  for (const type of ['pointerdown', 'pointerup'])
    board.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        pointerType: 'mouse',
        button: 0,
        buttons: type === 'pointerup' ? 0 : 1,
        clientX,
        clientY,
      })
    );
}
function freeze(ms: number): void {
  for (const animation of document.getAnimations()) {
    animation.pause();
    animation.currentTime = ms;
  }
}
const api = {
  benchmark() {
    boardSlot.unmount();
    clock.advance(1000);
    audio.clear();
    boardSlot.mountBoard(true);
  },
  sounds: audio.played,
  configure(patch: ChessBoardProps) {
    setConfig((prev) => ({ ...prev, ...patch }));
  },
  reset(next: ChessBoardProps) {
    boardSlot.unmount();
    setLowEnd(false);
    reducedMotion(false);
    setConfig({
      fen: INITIAL,
      size: 320,
      sound: false,
      highlightLastMove: false,
      ...next,
      fenSyncKey: (config().fenSyncKey ?? 0) + 1,
    });
    clock.advance(1000);
    boardSlot.mountBoard();
    host().focus();
  },
  tap,
  tapAt,
  move(from: Square, to: Square) {
    tap(from);
    tap(to);
    freeze(0);
  },
  freeze,
  lowEndDevice: setLowEnd,
  reducedMotion,
  play() {
    for (const animation of document.getAnimations()) {
      animation.currentTime = 0;
      animation.play();
    }
  },
  advance: (ms: number) => clock.advance(ms),
  parent,
  now: () => performance.now(),
  paint: () =>
    new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
};
Object.assign(window, {
  boardExample: api,
  boardExampleReady: Promise.resolve(),
});
export type BrowserExample = typeof api;
