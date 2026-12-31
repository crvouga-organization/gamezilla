import type { DinosaurParts } from './catalog';
import { frameBudget } from './motion';
import type { Frame } from './performance';
import { mountStage } from './stage';

type Scene = { yaw: number; pitch: number; frame?: Frame | undefined };
type Shape = { look: DinosaurParts; happy: boolean };
type Stage = NonNullable<ReturnType<typeof mountStage>>;

function nextTurn(host: Window): Promise<void> {
  return new Promise((resolve) => {
    host.requestAnimationFrame(() => host.setTimeout(resolve, 0));
  });
}

export function presenter(
  stage: Stage,
  present: () => Promise<boolean>,
  fail: () => void,
  opened?: Promise<void>
) {
  let active = true;
  let busy = opened !== undefined;
  let shape: Shape | undefined;
  let next: Scene | undefined;
  const failed = () => {
    if (active) fail();
  };
  const queue = {
    async paint() {
      if (!active || busy || !next) return;
      busy = true;
      try {
        if (shape) stage.sculpt(shape.look, shape.happy);
        shape = undefined;
        stage.draw(next.yaw, next.pitch, next.frame);
        next = undefined;
        if (!(await present())) {
          failed();
          return;
        }
        busy = false;
        void queue.paint();
      } catch {
        failed();
      }
    },
  };
  void opened?.then(() => {
    busy = false;
    void queue.paint();
  });
  return {
    sculpt(look: DinosaurParts, happy: boolean) {
      shape = { look, happy };
    },
    draw(yaw: number, pitch: number, frame?: Frame) {
      next = { yaw, pitch, frame };
      void queue.paint();
    },
    dispose() {
      active = false;
      stage.dispose();
    },
  };
}

function drawingSurface(canvas: HTMLCanvasElement) {
  if (typeof OffscreenCanvas !== 'undefined')
    return new OffscreenCanvas(canvas.width, canvas.height);
  const source = canvas.ownerDocument.createElement('canvas');
  source.width = canvas.width;
  source.height = canvas.height;
  return source;
}

export function display(
  canvas: HTMLCanvasElement,
  portrait: boolean,
  tier: 'light' | 'full',
  painted: () => void
) {
  const host = canvas.ownerDocument.defaultView;
  if (!host) return null;
  const budget = frameBudget(tier);
  const lost = () => canvas.dispatchEvent(new Event('webglcontextlost'));
  const source = drawingSurface(canvas);
  const stage = mountStage(source, portrait);
  if (!stage) return null;
  const gl = source.getContext('webgl2');
  const front = canvas.getContext('2d');
  if (!gl || !front) {
    stage.dispose();
    return null;
  }
  let active = true;
  const image = new ImageData(canvas.width, canvas.height);
  const pixels = new Uint8ClampedArray(image.data.length);
  source.addEventListener('webglcontextlost', lost);
  const renderer = presenter(
    stage,
    async () => {
      const start = host.performance.now();
      const result = await snapshot(gl, host, { pixels, image });
      if (!active || !result) return false;
      if (
        !host.document.hidden &&
        !budget.presented(host.performance.now() - start)
      )
        return false;
      front.putImageData(result, 0, 0);
      painted();
      return true;
    },
    lost,
    nextTurn(host)
  );
  return {
    ...renderer,
    interval: budget.interval,
    dispose() {
      active = false;
      source.removeEventListener('webglcontextlost', lost);
      renderer.dispose();
      if (!gl.isContextLost())
        gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}

async function snapshot(
  gl: WebGL2RenderingContext,
  host: Window,
  reuse?: { pixels: Uint8ClampedArray; image: ImageData }
) {
  const side = gl.drawingBufferWidth;
  if (side === 0 || gl.isContextLost()) return null;
  const buffer = gl.createBuffer();
  const row = side * 4;
  const size = row * side;
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
  gl.bufferData(gl.PIXEL_PACK_BUFFER, size, gl.STREAM_READ);
  gl.readPixels(0, 0, side, side, gl.RGBA, gl.UNSIGNED_BYTE, 0);
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
  const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  gl.flush();
  try {
    if (!fence) return null;
    for (let n = 0; n < 60; n++) {
      await new Promise((resolve) => host.requestAnimationFrame(resolve));
      const state = gl.clientWaitSync(fence, 0, 0);
      if (state === gl.WAIT_FAILED) return null;
      if (state === gl.TIMEOUT_EXPIRED) continue;
      const pixels = reuse?.pixels ?? new Uint8ClampedArray(size);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, pixels);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      const upright = reuse?.image ?? new ImageData(side, side);
      for (let y = 0; y < side; y++) {
        upright.data.set(
          pixels.subarray(y * row, (y + 1) * row),
          (side - y - 1) * row
        );
      }
      return upright;
    }
    return null;
  } finally {
    gl.deleteSync(fence);
    gl.deleteBuffer(buffer);
  }
}

const side = 136;
function createPortraits(doc: Document) {
  const host = doc.defaultView;
  if (!host || typeof OffscreenCanvas === 'undefined') return null;
  const source = new OffscreenCanvas(side, side);
  const stage = mountStage(source, true);
  const gl = source.getContext('webgl2');
  if (!stage || !gl) return null;
  const cache = new Map<string, ImageData>();
  let queue = nextTurn(host);
  let failed = false;
  const stop = () => {
    failed = true;
    cache.clear();
    studios.set(doc, null);
  };
  source.addEventListener('webglcontextlost', stop);
  return (look: DinosaurParts, active: () => boolean) => {
    const key = JSON.stringify(look);
    const image = queue.then(async () => {
      if (failed || !active() || doc.hidden) return null;
      const previous = cache.get(key);
      if (previous) {
        cache.delete(key);
        cache.set(key, previous);
        return previous;
      }
      stage.sculpt(look, false);
      stage.draw(-0.47, 0.086);
      const result = await snapshot(gl, host);
      if (result) {
        const first = cache.keys().next();
        if (cache.size >= 48 && !first.done) cache.delete(first.value);
        cache.set(key, result);
      } else stop();
      return result;
    });
    queue = image.then(() => undefined, stop);
    return image;
  };
}
const studios = new WeakMap<Document, ReturnType<typeof createPortraits>>();
export async function thumbnail(
  target: HTMLCanvasElement,
  look: DinosaurParts,
  active: () => boolean
) {
  const doc = target.ownerDocument;
  if (!studios.has(doc)) studios.set(doc, createPortraits(doc));
  const image = await studios.get(doc)?.(look, active);
  const context = target.getContext('2d');
  if (!image || !context || !active()) return false;
  context.putImageData(image, 0, 0);
  return true;
}
