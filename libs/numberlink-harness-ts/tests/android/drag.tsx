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
      <IdProvider createId={() => `pair-${++nextId}`} random={() => 0.5}>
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
    capture: true,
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
  const listener = new AbortController();
  const { signal } = listener;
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
  const options = { capture: true, signal };
  board.addEventListener(
    'pointerdown',
    (event) => {
      counts.pointerType = event.pointerType;
    },
    { signal }
  );
  board.addEventListener('drawingstart', () => counts.starts++, { signal });
  board.addEventListener('pointerrawupdate', sample, options);
  board.addEventListener('pointermove', sample, options);
  board.addEventListener('pointercancel', () => counts.cancelled++, options);
  board.addEventListener('lostpointercapture', () => counts.lost++, options);
  window.addEventListener('blur', () => counts.blurs++, { signal });
  return {
    counts,
    stop: () => listener.abort(),
    take() {
      const move = last;
      last = undefined;
      return move;
    },
  };
}

function captureStartup(board: HTMLElement) {
  let startTime = 0;
  let downDispatchMs = 0;
  board.addEventListener(
    'pointerdown',
    (event) => {
      startTime = event.timeStamp;
      downDispatchMs = performance.now() - startTime;
    },
    { once: true, capture: true }
  );
  const startup: number[] = [];
  return {
    offset(input: number) {
      const offset = input - startTime;
      if (startup.length < 5) startup.push(offset);
      return offset;
    },
    report(dispatch: number[], processing: number[]) {
      return {
        downDispatchMs,
        moves: startup.map((offsetMs, i) => ({
          offsetMs,
          dispatchMs: dispatch[i],
          processingMs: processing[i],
        })),
      };
    },
  };
}

function observeStroke(board: HTMLElement, record: () => void) {
  let latest = '';
  let pending = false;
  function accept(event: Event) {
    if (
      event.target !== board ||
      !event.defaultPrevented ||
      !(event instanceof CustomEvent)
    )
      return;
    const detail: unknown = event.detail;
    if (!detail || typeof detail !== 'object' || !('vertices' in detail))
      return;
    const payload = detail.vertices;
    if (typeof payload !== 'string' || !payload.includes(':')) return;
    latest = payload.slice(payload.indexOf(':') + 1);
    if (pending) return;
    pending = true;
    queueMicrotask(() => {
      pending = false;
      record();
    });
  }
  window.addEventListener('drawingstroke', accept);
  return {
    latest: () => latest,
    stop: () => window.removeEventListener('drawingstroke', accept),
  };
}

function recordDrag(board: HTMLElement) {
  const offsets: number[] = [];
  const latency: number[] = [];
  const intervals: number[][] = [];
  const startup = captureStartup(board);
  const dispatch: number[] = [];
  const processing: number[] = [];
  const capture = captureFrames(board);
  const input = captureInput(board);
  const observer = observeStroke(board, () => {
    const lastMove = input.take();
    if (!lastMove) return;
    const offset = startup.offset(lastMove.input);
    offsets.push(offset);
    const end = performance.now();
    dispatch.push(lastMove.start - lastMove.input);
    processing.push(end - lastMove.start);
    latency.push(end - lastMove.input);
    const interval = Math.floor(offset / 500);
    (intervals[interval] ??= []).push(end - lastMove.input);
  });
  return {
    vertices: observer.latest,
    latency,
    intervals,
    dispatch,
    processing,
    startup: () => startup.report(dispatch, processing),
    offsets,
    counts: input.counts,
    frames: capture.frames,
    finish() {
      input.stop();
      capture.stop();
      observer.stop();
    },
  };
}
type ControlMode = 'raw' | 'input';

function controlLine(board: HTMLElement, mode: ControlMode) {
  const terrain = board.querySelector<SVGSVGElement>(
    'svg[data-layer="terrain"]'
  );
  if (!terrain) throw new Error('Missing path layer');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', terrain.getAttribute('class') ?? '');
  svg.setAttribute('viewBox', terrain.getAttribute('viewBox') ?? '');
  svg.setAttribute('data-live', '');
  const line = document.createElementNS(
    'http://www.w3.org/2000/svg',
    'polyline'
  );
  line.setAttribute('stroke', 'currentColor');
  line.setAttribute('stroke-width', '32');
  svg.append(line);
  terrain.before(svg);
  return {
    element: svg,
    draw(x: number) {
      if (mode === 'raw') line.setAttribute('points', `50,50 ${x},50`);
    },
  };
}

function startControl(board: HTMLElement, mode: ControlMode) {
  const capture = captureFrames(board);
  const processing: number[] = [];
  const line = controlLine(board, mode);
  const box = board.getBoundingClientRect();
  const dispatch: number[] = [];
  const latency: number[] = [];
  const listener = new AbortController();
  const options = { capture: true, signal: listener.signal };
  board.addEventListener(
    'pointerdown',
    (event) => {
      event.stopImmediatePropagation();
      board.setPointerCapture(event.pointerId);
      board.dispatchEvent(new Event('drawingstart', { bubbles: true }));
    },
    options
  );
  board.addEventListener(
    'pointerrawupdate',
    (event) => {
      if (!(event instanceof PointerEvent)) return;
      const start = performance.now();
      event.stopImmediatePropagation();
      line.draw(((event.clientX - box.left) / box.width) * 2000);
      const end = performance.now();
      processing.push(end - start);
      latency.push(end - event.timeStamp);
      dispatch.push(start - event.timeStamp);
    },
    options
  );
  return () => {
    listener.abort();
    capture.stop();
    line.element.remove();
    return {
      moves: dispatch.length,
      p95ProcessingMs: percentile(processing, 0.95),
      p95FrameMs: percentile(capture.frames, 0.95),
      p95Ms: percentile(latency, 0.95),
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

function createStrokeRecorder(board: HTMLElement) {
  let trace = recordDrag(board);
  return {
    repeat() {
      trace = recordDrag(board);
      return {};
    },
    finish() {
      trace.finish();
      return trace;
    },
  };
}

const recorder = createStrokeRecorder(board);
const inputReady = trackInputReadiness(board);

function percentile(samples: number[], fraction: number) {
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * fraction) - 1] ?? null;
}

function strokeMarker(root: HTMLElement) {
  const circle = root.querySelector<SVGCircleElement>(
    '[data-loose-end="row-0"]'
  );
  const screen = circle?.getScreenCTM();
  if (!circle || !screen) return undefined;
  return new DOMPoint(
    circle.cx.baseVal.value,
    circle.cy.baseVal.value
  ).matrixTransform(screen);
}

Object.assign(window, {
  numberlinkProbe: {
    repeat: recorder.repeat,
    startControl(mode: ControlMode) {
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
      const trace = recorder.finish();
      const { latency, frames } = trace;
      const line = board.querySelector<SVGPolylineElement>(
        '[data-path="row-0"]'
      );
      const buffered = trace.vertices();
      line?.ownerSVGElement?.dispatchEvent(new Event('drawingrestore'));
      const points = line?.points;
      const tip = points?.numberOfItems
        ? points.getItem(points.numberOfItems - 1)
        : undefined;
      const marker = strokeMarker(board);
      const layer = line?.ownerSVGElement?.getScreenCTM();
      const matrix = line?.getScreenCTM();
      const end = matrix && tip?.matrixTransform(matrix);
      const position = layer && end?.matrixTransform(layer.inverse());
      return {
        direct: line?.hasAttribute('data-direct') === true,
        deferredLabels: board.hasAttribute('data-defer-labels'),
        nativePair: board.hasAttribute('data-native-pair'),
        reserved:
          line?.ownerSVGElement?.getAttribute('visibility') === 'hidden',
        nativeStroke:
          line?.ownerSVGElement?.hasAttribute('data-buffered') === true &&
          !!buffered &&
          line.getAttribute('points') === buffered,
        markerAligned: Boolean(
          marker && end && Math.hypot(marker.x - end.x, marker.y - end.y) < 1
        ),
        column:
          position && Math.hypot(position.x - 1850, position.y - 50) < 1
            ? Math.round((position.x - 50) / 100)
            : -1,
        ...trace.counts,
        offsets: trace.offsets,
        startup: trace.startup(),
        updates: latency.length,
        medianMs: percentile(latency, 0.5),
        p95Ms: percentile(latency, 0.95),
        halfSeconds: trace.intervals.map((samples) => ({
          updates: samples.length,
          p95Ms: percentile(samples, 0.95),
        })),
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
