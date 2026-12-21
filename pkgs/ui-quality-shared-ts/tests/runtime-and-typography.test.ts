import { describe, expect, test } from 'bun:test';
import { evaluateRuntimeHygiene } from '../src/runtime-hygiene';
import type { RawRgbaFrame } from '../src/types';
import {
  evaluateFixtureWarnings,
  evaluateTypographyViolations,
  measureNonBgInkRatio,
} from '../src/typography-fixture';
import { fixtureBrandName } from './fixture-brand';

function frameWithInkBox(
  width: number,
  height: number,
  inkW: number,
  inkH: number
): RawRgbaFrame {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const isInk = x >= 20 && x < 20 + inkW && y >= 20 && y < 20 + inkH;
      data[idx] = isInk ? 230 : 27;
      data[idx + 1] = isInk ? 230 : 26;
      data[idx + 2] = isInk ? 240 : 31;
      data[idx + 3] = 255;
    }
  }
  return { width, height, data };
}

describe('runtime visual hygiene', () => {
  test('flags errors, broken media, unloaded fonts, and leaked placeholders', () => {
    const violations = evaluateRuntimeHygiene({
      pageErrors: ['TypeError: cannot read properties of undefined'],
      consoleErrors: [
        'Failed to load resource: net::ERR_FAILED',
        'Uncaught render mismatch',
      ],
      consoleWarnings: [],
      failedRequests: [
        {
          url: 'http://127.0.0.1/assets/missing.png',
          status: 404,
          resourceType: 'image',
        },
      ],
      brokenImages: [
        {
          target: 'img[Avatar]',
          src: '/assets/missing.png',
          rect: { x: 10, y: 10, width: 40, height: 40 },
        },
      ],
      brokenSvgs: [
        {
          target: 'svg[Icon]',
          reason: 'svg has no drawable primitives',
          rect: { x: 60, y: 10, width: 24, height: 24 },
        },
      ],
      unloadedFonts: ['Inter'],
      visibleTextChunks: [
        { target: 'h1', text: fixtureBrandName },
        { target: 'p', text: 'Score: NaN' },
        { target: 'span', text: 'Value is [object Object]' },
        { target: 'p', text: 'Lorem ipsum dolor sit amet' },
        { target: 'span', text: 'Status: undefined' },
        { target: 'p', text: 'Real production copy without issues' },
      ],
    });
    const rules = violations.map((v) => v.rule);
    expect(rules).toContain('runtime-page-error');
    expect(rules).toContain('runtime-console-error');
    expect(rules).toContain('failed-asset-load');
    expect(rules).toContain('broken-image');
    expect(rules).toContain('broken-svg');
    expect(rules).toContain('unloaded-font');
    expect(
      violations.filter((v) => v.rule === 'placeholder-text-leak')
    ).toHaveLength(5);
    expect(
      violations.filter((v) => v.rule === 'runtime-console-error')
    ).toHaveLength(1);
  });
});

test('runtime visual hygiene flags browser console warnings as blocking violations', () => {
  const violations = evaluateRuntimeHygiene({
    pageErrors: [],
    consoleErrors: [],
    consoleWarnings: [
      '[STRICT_READ_UNTRACKED] Reactive value read directly in an effect callback',
    ],
    failedRequests: [],
    brokenImages: [],
    brokenSvgs: [],
    unloadedFonts: [],
    visibleTextChunks: [],
  });
  expect(violations).toEqual([
    {
      category: 'runtime',
      rule: 'runtime-console-warning',
      target: 'console',
      detail:
        '[STRICT_READ_UNTRACKED] Reactive value read directly in an effect callback',
    },
  ]);
});

describe('typography wrapping', () => {
  test('detects wrapped badges, wrapped short button labels, and ragged key-value rows', () => {
    const violations = evaluateTypographyViolations(
      [
        {
          target: 'span[Badge] "In Progress"',
          kind: 'badge',
          text: 'In Progress',
          lineCount: 2,
          lineHeightPx: 16,
          rect: { x: 10, y: 10, width: 50, height: 34 },
        },
        {
          target: 'button "Save changes"',
          kind: 'button',
          text: 'Save changes',
          lineCount: 2,
          lineHeightPx: 20,
          rect: { x: 10, y: 50, width: 64, height: 44 },
        },
        {
          target:
            'button "Long explanatory button that is intentionally descriptive and long"',
          kind: 'button',
          text: 'Long explanatory button that is intentionally descriptive and long',
          lineCount: 2,
          lineHeightPx: 20,
          rect: { x: 10, y: 100, width: 180, height: 44 },
        },
      ],
      [
        {
          target: 'div[MenuRow] "Device"',
          valueText: 'Chrome on Linux x86_64 Desktop Browser',
          rowWidth: 360,
          valueWidth: 90,
          valueLineCount: 4,
          rect: { x: 250, y: 10, width: 90, height: 72 },
        },
      ]
    );
    expect(violations.map((v) => v.rule)).toEqual([
      'badge-wrapped',
      'control-label-wrapped',
      'ragged-key-value-wrap',
    ]);
  });
});

describe('typography overflow and command-bar labels', () => {
  test('detects overflowing control labels and allows 2-line command-bar labels', () => {
    const violations = evaluateTypographyViolations(
      [
        {
          target: 'button[submit] "Play word"',
          kind: 'button',
          text: 'Play word',
          lineCount: 1,
          lineHeightPx: 20,
          overflowing: true,
          rect: { x: 10, y: 10, width: 72, height: 44 },
        },
        {
          target: 'button[bar] "Offer draw"',
          kind: 'button',
          text: 'Offer draw',
          lineCount: 2,
          lineHeightPx: 16,
          inCommandBar: true,
          rect: { x: 10, y: 60, width: 64, height: 44 },
        },
        {
          target: 'button[bar] "Offer another draw"',
          kind: 'button',
          text: 'Offer another draw',
          lineCount: 3,
          lineHeightPx: 16,
          inCommandBar: true,
          rect: { x: 10, y: 110, width: 64, height: 64 },
        },
      ],
      []
    );
    expect(violations.map((v) => v.rule)).toEqual([
      'control-label-overflow',
      'control-label-wrapped',
    ]);
  });
});

describe('fixture hygiene', () => {
  test('flags empty-canvas screen fixtures (<5% ink) as warnings, not errors', () => {
    const sparse = frameWithInkBox(200, 200, 20, 20);
    const sparseRatio = measureNonBgInkRatio(sparse);
    expect(sparseRatio).toBeLessThan(0.05);
    const warnings = evaluateFixtureWarnings({
      title: 'Screens/Profile/Empty',
      storyId: 'screens-profile-empty--default',
      nonBgInkRatio: sparseRatio,
    });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]?.rule).toBe('empty-canvas-fixture');

    const rich = frameWithInkBox(200, 200, 120, 120);
    const richRatio = measureNonBgInkRatio(rich);
    expect(richRatio).toBeGreaterThan(0.2);
    expect(
      evaluateFixtureWarnings({
        title: 'Screens/Profile/Rich',
        storyId: 'screens-profile-rich--default',
        nonBgInkRatio: richRatio,
      })
    ).toEqual([]);
  });
});
