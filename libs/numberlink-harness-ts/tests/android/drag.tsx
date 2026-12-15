// @io-wall-ok clock timers
import { DenseDragExample } from '@libs/numberlink-client-ts/numberlink-drag.example';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { mountApplication } from '@pkgs/ui-root-client-ts/mount';
import { SurfaceStackProvider } from '@pkgs/ui-root-client-ts/surface-stack';
import { ThemeProvider } from '@pkgs/ui-root-client-ts/theme-context';
import { IdProvider } from '@pkgs/uuid-client-ts/solid';
import { flush } from 'solid-js';

const time = createHarnessClock();
function mountBoard() {
  let nextId = 0;
  mountApplication(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <IdProvider createId={() => 'pair-' + ++nextId} random={() => 0.5}>
        <ThemeProvider>
          <SurfaceStackProvider>
            <DenseDragExample />
          </SurfaceStackProvider>
        </ThemeProvider>
      </IdProvider>
    </ClockProvider>
  ));
  flush();
}
mountBoard();
const board = document.querySelector<HTMLElement>(
  '[data-testid="numberlink-board"]'
);
if (!board) throw new Error('Missing Numberlink board');
function captureFrames(board: HTMLElement) {
  const frames: number[] = [];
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
  return {
    frames,
    stop() {
      finished = true;
    },
  };
}

function captureInput(board: HTMLElement) {
  const counts = {
    pointerType: '',
    starts: 0,
    raw: 0,
    moves: 0,
    cancelled: 0,
    lost: 0,
    blurs: 0,
  };
  let last: { input: number; start: number } | undefined;
  function sample(event: Event) {
    if (event.type === 'pointerrawupdate') counts.raw++;
    else {
      counts.moves++;
      if (counts.raw > 0) return;
    }
    last = { input: event.timeStamp, start: performance.now() };
  }
  board.addEventListener('pointerdown', (event) => {
    counts.pointerType = event.pointerType;
  });
  board.addEventListener('drawingstart', () => counts.starts++);
  board.addEventListener('pointerrawupdate', sample, true);
  board.addEventListener('pointermove', sample, true);
  board.addEventListener('pointercancel', () => counts.cancelled++, true);
  board.addEventListener('lostpointercapture', () => counts.lost++, true);
  window.addEventListener('blur', () => counts.blurs++);
  return {
    counts,
    take() {
      const move = last;
      last = undefined;
      return move;
    },
  };
}

function recordDrag(board: HTMLElement) {
  const latency: number[] = [];
  const dispatch: number[] = [];
  const processing: number[] = [];
  const capture = captureFrames(board);
  const input = captureInput(board);
  const observer = new MutationObserver((records) => {
    if (
      !records.some(
        (record) =>
          record.target instanceof Element &&
          record.target.getAttribute('data-path') === 'row-0'
      )
    )
      return;
    const lastMove = input.take();
    if (!lastMove) return;
    const end = performance.now();
    dispatch.push(lastMove.start - lastMove.input);
    processing.push(end - lastMove.start);
    latency.push(end - lastMove.input);
  });
  observer.observe(board, {
    subtree: true,
    attributes: true,
    attributeFilter: ['points'],
  });

  return {
    latency,
    dispatch,
    processing,
    counts: input.counts,
    frames: capture.frames,
    finish() {
      capture.stop();
      observer.disconnect();
    },
  };
}
function startControl(board: HTMLElement, mode: 'buffered' | 'raw' | 'input') {
  const svg = board.querySelector('svg[data-layer="stroke"]');
  if (!svg) throw new Error('Missing path layer');
  const line = document.createElementNS(
    'http://www.w3.org/2000/svg',
    'polyline'
  );
  line.setAttribute('stroke', 'currentColor');
  line.setAttribute('stroke-width', '32');
  svg.append(line);
  const box = board.getBoundingClientRect();
  const dispatch: number[] = [];
  const listener = new AbortController();
  const options = { capture: true, signal: listener.signal };
  board.addEventListener(
    'pointerdown',
    (event) => {
      event.stopImmediatePropagation();
      board.setPointerCapture(event.pointerId);
      if (mode !== 'buffered')
        board.dispatchEvent(new Event('drawingstart', { bubbles: true }));
    },
    options
  );
  board.addEventListener(
    mode === 'buffered' ? 'pointermove' : 'pointerrawupdate',
    (event) => {
      if (!(event instanceof PointerEvent)) return;
      const start = performance.now();
      event.stopImmediatePropagation();
      if (mode !== 'input') {
        const x = ((event.clientX - box.left) / box.width) * 2000;
        line.setAttribute('points', `50,50 ${x},50`);
      }
      dispatch.push(start - event.timeStamp);
    },
    options
  );
  return () => {
    listener.abort();
    line.remove();
    return {
      moves: dispatch.length,
      medianDispatchMs: percentile(dispatch, 0.5),
      p95DispatchMs: percentile(dispatch, 0.95),
    };
  };
}
function trackInputReadiness(board: HTMLElement) {
  const listener = new AbortController();
  function onRelease(event: PointerEvent) {
    if (event.clientY <= board.getBoundingClientRect().bottom) return;
    listener.abort();
  }
  const { signal } = listener;
  document.addEventListener('pointerup', onRelease, { signal });
  return () => signal.aborted;
}

const trace = recordDrag(board);
const inputReady = trackInputReadiness(board);

function percentile(samples: number[], fraction: number) {
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * fraction) - 1] ?? null;
}

Object.assign(window, {
  numberlinkProbe: {
    startControl(mode: 'buffered' | 'raw' | 'input') {
      Object.assign(window, { controlMetrics: startControl(board, mode) });
      return {};
    },
    bounds() {
      const box = board.getBoundingClientRect();
      const pitch = box.width / 20;
      const scale = window.devicePixelRatio;
      return {
        inputReady: inputReady(),
        probeX: (box.left + box.width / 2) * scale,
        probeY: (box.bottom + 20) * scale,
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
        ...trace.counts,
        updates: latency.length,
        medianMs: percentile(latency, 0.5),
        p95Ms: percentile(latency, 0.95),
        medianDispatchMs: percentile(trace.dispatch, 0.5),
        p95DispatchMs: percentile(trace.dispatch, 0.95),
        medianProcessingMs: percentile(trace.processing, 0.5),
        p95ProcessingMs: percentile(trace.processing, 0.95),
        p95FrameMs: percentile(frames, 0.95),
        framesOver25Ms: frames.filter((ms) => ms > 25).length,
        frames: frames.length,
      };
    },
  },
});
