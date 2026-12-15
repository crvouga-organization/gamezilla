// @io-wall-ok clock timers
import { DENSE_NUMBERLINK } from '@libs/numberlink-client-ts/numberlink-extremes.example';
import { NumberlinkPlayer } from '@libs/numberlink-client-ts/numberlink-player';
import { withTestI18n } from '@pkgs/bun-test-solid-client-ts/test-i18n';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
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

const time = createHarnessClock();
function mountBoard() {
  let nextId = 0;
  mountApplication(
    withTestI18n(() => (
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
    ))
  );
  flush();
}
mountBoard();
const board = document.querySelector<HTMLElement>(
  '[data-testid="numberlink-board"]'
);
if (!board) throw new Error('Missing Numberlink board');
function recordDrag(board: HTMLElement) {
  const latency: number[] = [];
  const frames: number[] = [];
  let lastMove: number | undefined;
  let finished = false;
  async function recordFrames() {
    let lastFrame: number | undefined;
    for (let i = 0; i < 1800 && !finished; i++) {
      const time = await new Promise<number>((resolve) =>
        requestAnimationFrame(resolve)
      );
      if (lastFrame !== undefined) frames.push(time - lastFrame);
      lastFrame = time;
    }
  }
  board.addEventListener('pointerdown', () => void recordFrames(), {
    once: true,
  });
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

  return {
    latency,
    frames,
    finish() {
      finished = true;
      observer.disconnect();
    },
  };
}
const trace = recordDrag(board);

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
      trace.finish();
      const { latency, frames } = trace;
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
