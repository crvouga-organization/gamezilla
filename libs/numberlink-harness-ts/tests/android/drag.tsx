import { DENSE_NUMBERLINK } from '@libs/numberlink-client-ts/numberlink-extremes.example';
import { NumberlinkPlayer } from '@libs/numberlink-client-ts/numberlink-player';
import { renderNumberlink } from '../numberlink-client-fixture';

const definition = JSON.stringify(DENSE_NUMBERLINK);
const state = JSON.stringify({
  paths: Array.from({ length: 19 }, (_, index) => ({
    pairId: `row-${index + 1}`,
    cells: Array.from({ length: 20 }, (_, x) => ({ x, y: index + 1 })),
  })),
});

const view = renderNumberlink(() => (
  <NumberlinkPlayer
    definition={definition}
    state={state}
    disabled={false}
    onAction={() => undefined}
  />
));
const board = view.getByTestId('numberlink-board');
const latency: number[] = [];
const frames: number[] = [];
let lastMove: number | undefined;
let lastFrame: number | undefined;
function frame(time: number) {
  if (lastFrame !== undefined) frames.push(time - lastFrame);
  lastFrame = time;
  requestAnimationFrame(frame);
}
board.addEventListener('pointerdown', () => requestAnimationFrame(frame));
board.addEventListener('pointermove', (event) => {
  lastMove = event.timeStamp;
}, true);
const observer = new MutationObserver((records) => {
  if (lastMove === undefined) return;
  if (!records.some(record => record.target instanceof Element && record.target.getAttribute('data-path') === 'row-0')) return;
  latency.push(performance.now() - lastMove);
  lastMove = undefined;
});
observer.observe(board, {subtree: true, attributes: true, attributeFilter: ['points']});

function percentile(samples: number[], fraction: number) {
  const sorted = [...samples].sort((a,b) => a-b);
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
      const points = board.querySelector('[data-path="row-0"]')?.getAttribute('points');
      return {
        column: (points?.split(' ').length ?? 0) - 1,
        updates: latency.length,
        medianMs: percentile(latency, 0.5),
        p95Ms: percentile(latency, 0.95),
        p95FrameMs: percentile(frames, 0.95),
        framesOver25Ms: frames.filter(ms => ms > 25).length,
        frames: frames.length,
      };
    },
  },
});
