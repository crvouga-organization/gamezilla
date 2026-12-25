import { describe, expect, test } from 'bun:test';
import {
  apcaContrast,
  compositeOver,
  evaluateRenderedContrast,
  evaluateSurfaceSeparation,
  wcagContrastRatio,
} from '../src/contrast';
import type { PixelBox, RawRgbaFrame } from '../src/types';

function solidFrame(
  width: number,
  height: number,
  rgb: readonly [number, number, number]
): RawRgbaFrame {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = rgb[0];
    data[i * 4 + 1] = rgb[1];
    data[i * 4 + 2] = rgb[2];
    data[i * 4 + 3] = 255;
  }
  return { width, height, data };
}

function paintRect(
  frame: RawRgbaFrame,
  rect: PixelBox,
  rgb: readonly [number, number, number]
): void {
  for (let y = rect.y; y < rect.y + rect.height; y++) {
    for (let x = rect.x; x < rect.x + rect.width; x++) {
      if (x < 0 || y < 0 || x >= frame.width || y >= frame.height) continue;
      const idx = (y * frame.width + x) * 4;
      frame.data[idx] = rgb[0];
      frame.data[idx + 1] = rgb[1];
      frame.data[idx + 2] = rgb[2];
      frame.data[idx + 3] = 255;
    }
  }
}

describe('rendered text contrast', () => {
  test('computes WCAG AA contrast ratio and APCA Lc accurately', () => {
    expect(wcagContrastRatio([255, 255, 255], [0, 0, 0])).toBeCloseTo(21, 1);
    expect(wcagContrastRatio([120, 120, 120], [120, 120, 120])).toBeCloseTo(
      1,
      2
    );
    expect(
      Math.abs(apcaContrast([245, 245, 250], [27, 26, 31]))
    ).toBeGreaterThan(90);
    expect(Math.abs(apcaContrast([52, 50, 58], [27, 26, 31]))).toBeLessThan(15);
    expect(
      compositeOver({ r: 255, g: 255, b: 255, a: 0.5 }, [0, 0, 0])
    ).toEqual([128, 128, 128]);
  });

  test('flags low-contrast text on dark surface and passes crisp text', () => {
    const frame = solidFrame(200, 120, [27, 26, 31]);
    paintRect(frame, { x: 24, y: 24, width: 60, height: 14 }, [55, 53, 62]);
    paintRect(frame, { x: 24, y: 64, width: 60, height: 14 }, [235, 234, 242]);
    const violations = evaluateRenderedContrast(frame, [
      {
        target: 'p "Faint label"',
        text: 'Faint label',
        rect: { x: 20, y: 20, width: 70, height: 20 },
        fontSizePx: 14,
        fontWeight: 400,
        color: { r: 55, g: 53, b: 62, a: 1 },
        isDisabled: false,
        isControl: false,
      },
      {
        target: 'p "Clear label"',
        text: 'Clear label',
        rect: { x: 20, y: 60, width: 70, height: 20 },
        fontSizePx: 14,
        fontWeight: 400,
        color: { r: 235, g: 234, b: 242, a: 1 },
        isDisabled: false,
        isControl: false,
      },
      {
        target: 'button "Disabled"',
        text: 'Disabled',
        rect: { x: 20, y: 20, width: 70, height: 20 },
        fontSizePx: 14,
        fontWeight: 400,
        color: { r: 55, g: 53, b: 62, a: 1 },
        isDisabled: true,
        isControl: true,
      },
    ]);
    expect(violations).toHaveLength(1);
    expect(violations[0]?.rule).toBe('low-text-contrast');
    expect(violations[0]?.target).toBe('p "Faint label"');
  });
});

describe('translucent scrims & modal separation', () => {
  test('handles translucent scrim over backdrop accurately', () => {
    const frame = solidFrame(200, 120, [48, 47, 54]);
    const violations = evaluateRenderedContrast(frame, [
      {
        target: 'span "Translucent low"',
        text: 'Translucent low',
        rect: { x: 20, y: 20, width: 80, height: 16 },
        fontSizePx: 13,
        fontWeight: 400,
        color: { r: 255, g: 255, b: 255, a: 0.2 },
        isDisabled: false,
        isControl: false,
      },
    ]);
    expect(violations).toHaveLength(1);
    expect(violations[0]?.category).toBe('contrast');
  });

  test('detects modal surface blending into backdrop vs clearly separated modal', () => {
    const blended = solidFrame(300, 240, [32, 31, 37]);
    paintRect(blended, { x: 50, y: 40, width: 200, height: 140 }, [35, 34, 40]);
    const blendedViolations = evaluateSurfaceSeparation(blended, [
      {
        target: 'div[ModalContent]',
        kind: 'modal',
        rect: { x: 50, y: 40, width: 200, height: 140 },
        hasBorderOrShadow: false,
      },
    ]);
    expect(blendedViolations).toHaveLength(1);
    expect(blendedViolations[0]?.rule).toBe('modal-surface-blends');

    const separated = solidFrame(300, 240, [18, 17, 22]);
    paintRect(
      separated,
      { x: 50, y: 40, width: 200, height: 140 },
      [54, 52, 61]
    );
    expect(
      evaluateSurfaceSeparation(separated, [
        {
          target: 'div[ModalContent]',
          kind: 'modal',
          rect: { x: 50, y: 40, width: 200, height: 140 },
          hasBorderOrShadow: true,
        },
      ])
    ).toEqual([]);
  });
});

test.each([
  { size: 14, weight: 400, gray: 118, passes: true },
  { size: 14, weight: 400, gray: 119, passes: false },
  { size: 24, weight: 400, gray: 148, passes: true },
  { size: 24, weight: 400, gray: 149, passes: false },
  { size: 18.66, weight: 700, gray: 148, passes: false },
  { size: (14 * 96) / 72, weight: 700, gray: 148, passes: true },
  { size: 19, weight: 700, gray: 148, passes: true },
  { size: 19, weight: 600, gray: 148, passes: false },
])(
  'WCAG AA uses the unrounded contrast of $gray gray at size $size and weight $weight',
  ({ size, weight, gray, passes }) => {
    const frame = solidFrame(160, 100, [255, 255, 255]);
    const rect = { x: 16, y: 20, width: 96, height: 30 };
    paintRect(frame, { x: 20, y: 24, width: 60, height: 18 }, [
      gray,
      gray,
      gray,
    ]);
    paintRect(frame, { x: 88, y: 20, width: 10, height: 10 }, [0, 0, 0]);
    const findings = evaluateRenderedContrast(frame, [
      {
        text: 'White to move',
        target: 'board turn indicator',
        rect,
        fontSizePx: size,
        fontWeight: weight,
        color: { r: gray, g: gray, b: gray, a: 1 },
        isDisabled: false,
        isControl: false,
      },
    ]);
    expect(findings.map((entry) => entry.rule)).toEqual(
      passes ? [] : ['low-text-contrast']
    );
  }
);
