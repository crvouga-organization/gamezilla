import { assert } from '@platform/assert-shared/singleton';
import { type Background, drawBackground } from './canvas-draw';

export type { Background, BackgroundPainter } from './canvas-draw';

export function createPathBackgroundRenderer() {
  let canvas: OffscreenCanvas | undefined;
  return ({ width, height, columns, rows, frame, palette }: Background) => {
    if (!canvas || canvas.width !== width || canvas.height !== height)
      canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    if (!ctx || ctx.isContextLost())
      throw new Error('No offscreen drawing context');
    const gridWidth = columns * 100;
    const gridHeight = rows * 100;
    assert.positive(gridWidth, 'path grid width must be positive');
    assert.positive(gridHeight, 'path grid height must be positive');
    ctx.setTransform(width / gridWidth, 0, 0, height / gridHeight, 0, 0);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    drawBackground(ctx, frame, palette);
    return canvas.transferToImageBitmap();
  };
}
