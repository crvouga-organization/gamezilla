import { DENSE_NUMBERLINK } from '@libs/numberlink-client-ts/numberlink-extremes.example';
import { NumberlinkPlayer } from '@libs/numberlink-client-ts/numberlink-player';
import { setupI18n } from '@lingui/core';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { I18nProvider } from '@pkgs/lingui-solid-client-ts/runtime';
import { mountApplication } from '@pkgs/ui-root-client-ts/mount';
import { SurfaceStackProvider } from '@pkgs/ui-root-client-ts/surface-stack';
import { ThemeProvider } from '@pkgs/ui-root-client-ts/theme-context';
import { IdProvider } from '@pkgs/uuid-client-ts/solid';
import { flush } from 'solid-js';

const definition = JSON.stringify(DENSE_NUMBERLINK);
const state = JSON.stringify({
  paths: Array.from({ length: 19 }, (_, index) => ({
    pairId: `row-${index + 1}`,
    cells: Array.from({ length: 20 }, (_, x) => ({ x, y: index + 1 })),
  })),
});

const i18n = setupI18n({ locale: 'en', messages: { en: {} } });
const time = createHarnessClock();
let nextId = 0;
mountApplication(() => (
  <I18nProvider i18n={i18n}>
    <ClockProvider clock={time.clock} timers={time.timers}>
      <IdProvider createId={() => 'pair-' + ++nextId} random={() => 0.5}>
        <ThemeProvider>
          <SurfaceStackProvider>
            <NumberlinkPlayer
              definition={definition}
              state={state}
              disabled={false}
              onAction={() => undefined}
            />
          </SurfaceStackProvider>
        </ThemeProvider>
      </IdProvider>
    </ClockProvider>
  </I18nProvider>
));
flush();
const board = document.querySelector<HTMLElement>(
  '[data-testid="numberlink-board"]'
);
if (!board) throw new Error('Missing Numberlink board');
const latency: number[] = [];
const frames: number[] = [];
let lastMove: number | undefined;
let finished = false;
let lastFrame: number | undefined;
function frame(time: number) {
  if (lastFrame !== undefined) frames.push(time - lastFrame);
  lastFrame = time;
  if (!finished) requestAnimationFrame(frame);
}
board.addEventListener('pointerdown', () => requestAnimationFrame(frame));
board.addEventListener(
  'pointermove',
  (event) => {
    lastMove = event.timeStamp;
  },
  true
);
const observer = new MutationObserver((records) => {
  if (lastMove === undefined) return;
  if (
    !records.some(
      (record) =>
        record.target instanceof Element &&
        record.target.getAttribute('data-path') === 'row-0'
    )
  )
    return;
  latency.push(performance.now() - lastMove);
  lastMove = undefined;
});
observer.observe(board, {
  subtree: true,
  attributes: true,
  attributeFilter: ['points'],
});

function percentile(samples: number[], fraction: number) {
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * fraction) - 1] ?? null;
}

Object.assign(window, {
  numberlinkProbe: {
    bounds() {
      const box = board.getBoundingClientRect();
      const pitch = box.width / 20;
      const scale = window.devicePixelRatio;
      return {
        x: (box.left + pitch / 2) * scale,
        y: (box.top + pitch / 2) * scale,
        pitch: pitch * scale,
      };
    },
    metrics() {
      finished = true;
      const points = board
        .querySelector('[data-path="row-0"]')
        ?.getAttribute('points');
      return {
        column: (points?.split(' ').length ?? 0) - 1,
        updates: latency.length,
        medianMs: percentile(latency, 0.5),
        p95Ms: percentile(latency, 0.95),
        p95FrameMs: percentile(frames, 0.95),
        framesOver25Ms: frames.filter((ms) => ms > 25).length,
        frames: frames.length,
      };
    },
  },
});
