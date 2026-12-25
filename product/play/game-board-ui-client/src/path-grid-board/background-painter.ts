import type { BackgroundPainter, CanvasPalette } from './canvas-draw';
import type { LiveStrokeFrame } from './live-stroke';

type Size = {
  lastWidth: number;
  lastHeight: number;
  lastCols: number;
  lastRows: number;
};
export function createBackground(
  start: (() => BackgroundPainter | null) | undefined
) {
  let actor: BackgroundPainter | null | undefined;
  let target: LiveStrokeFrame | undefined;
  let misses = 0;
  let ready: ImageBitmap | undefined;
  function clear() {
    target = undefined;
    ready?.close();
    ready = undefined;
  }
  function dispose() {
    clear();
    actor?.stop();
    actor = null;
  }
  function prepare(frame: LiveStrokeFrame, palette: CanvasPalette, size: Size) {
    clear();
    if (
      frame.paths.length < 15 ||
      size.lastWidth > 4096 ||
      size.lastHeight > 4096
    )
      return;
    if (actor === undefined) actor = start?.() ?? null;
    if (!actor || actor.pending()) return;
    target = frame;
    void actor
      .ask({
        width: size.lastWidth,
        height: size.lastHeight,
        columns: size.lastCols,
        rows: size.lastRows,
        palette,
        frame: { ...frame, active: [] },
      })
      .then((bitmap) => {
        if (target === frame) ready = bitmap;
        else {
          bitmap.close();
          if (++misses >= 4) dispose();
        }
      }, dispose);
  }
  function take(frame: LiveStrokeFrame) {
    const bitmap = target === frame ? ready : undefined;
    if (bitmap) {
      ready = undefined;
      misses = 0;
    }
    clear();
    return bitmap;
  }
  return { prepare, take, clear, dispose };
}
