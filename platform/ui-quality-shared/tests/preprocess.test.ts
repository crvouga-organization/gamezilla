import { describe, expect, test } from 'bun:test';
import {
  computeSlidingWindows,
  extractClipChwCrop,
  rgbBytesToClipChw,
  UICLIP_IMAGE_SIZE,
} from '@platform/ui-quality-shared/preprocess';

describe('ui-quality preprocess', () => {
  test('computes square sliding windows for landscape and portrait images', () => {
    const landscape = computeSlidingWindows(448, 224);
    expect(landscape.resizedWidth).toBe(448);
    expect(landscape.resizedHeight).toBe(UICLIP_IMAGE_SIZE);
    expect(landscape.crops).toEqual([
      { left: 0, top: 0, width: 224, height: 224 },
      { left: 224, top: 0, width: 224, height: 224 },
    ]);

    const portrait = computeSlidingWindows(224, 448);
    expect(portrait.resizedWidth).toBe(UICLIP_IMAGE_SIZE);
    expect(portrait.resizedHeight).toBe(448);
    expect(portrait.crops).toEqual([
      { left: 0, top: 0, width: 224, height: 224 },
      { left: 0, top: 224, width: 224, height: 224 },
    ]);
  });

  test('normalizes RGB buffers and crops into CHW float tensors', () => {
    const rgb = new Uint8Array([255, 0, 128, 0, 255, 64]);
    const chw = rgbBytesToClipChw(rgb, 2, 1);
    expect(chw.length).toBe(6);
    expect(chw[0]).toBeGreaterThan(0);

    const crop = extractClipChwCrop(rgb, 2, {
      left: 1,
      top: 0,
      width: 1,
      height: 1,
    });
    expect(crop.length).toBe(3);
    expect(crop[0]).toBeCloseTo(chw[1] ?? 0, 6);
    expect(crop[1]).toBeCloseTo(chw[3] ?? 0, 6);
    expect(crop[2]).toBeCloseTo(chw[5] ?? 0, 6);
  });
});
