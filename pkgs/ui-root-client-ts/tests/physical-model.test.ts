import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { COLOR_PALETTES } from '@pkgs/ui-root-shared-ts/color-palette';
import {
  compositeOver,
  contrastRatio,
  parseColor,
} from '@pkgs/ui-root-shared-ts/contrast';
import { parseCssColor, rgbaToRgb8 } from '@pkgs/ui-root-shared-ts/css-color';

const PACKAGE = join(import.meta.dir, '..');

function read(name: string): Promise<string> {
  return new Promise<string>((resolve) => {
    resolve(Bun.file(join(PACKAGE, name)).text());
  });
}

describe('the physical model', () => {
  test('every solid tag is molded in a finish that keeps its label readable', async () => {
    const skin = await read('skin.css');
    const intents = [
      ...skin.matchAll(
        /\.badge\[data-intent="(\w+)"\]\[data-tone="solid"\] \{([^}]*)\}/g
      ),
    ];
    expect(intents.map((match) => match[1]).sort()).toEqual([
      'brand',
      'destructive',
      'info',
      'neutral',
      'reward',
      'success',
      'warning',
    ]);
    for (const [, intent, body] of intents) {
      expect(body, `${intent} badge`).toMatch(
        /background-image: var\(--ui-finish-(?:piece|action-[a-z]+)\);/
      );
      expect(body, `${intent} badge`).not.toMatch(/background:/);
    }
    expect(skin).toMatch(
      /\.badge\[data-tone="solid"\] \{\s*box-shadow: var\(--ui-elev-piece\);/
    );
  });

  test('no stylesheet outside the tokens draws an outline at a literal width', async () => {
    for (const name of ['skin.css', 'skin-keys.css', 'src/hosts.css']) {
      const css = await read(name);
      expect(css, name).not.toMatch(/box-shadow:[^;]*\b0 0 0 \d+px/);
    }
  });
});

function primaryContrast(
  inkColor: string,
  tintColor: string,
  faceColor: string
) {
  const ink = parseColor(inkColor);
  const tint = parseCssColor(tintColor);
  const face = parseCssColor(faceColor);
  if (!ink || !tint || !face) throw new Error('Invalid primary key colors');
  return contrastRatio(ink, rgbaToRgb8(compositeOver(tint, face)));
}

test('primary button and floating action tints preserve white labels across both gradient stops', async () => {
  const css = (await read('skin-keys.css')).replace(/\s+/g, ' ');
  const selector = ':is(.btn, .fab)[data-face="primary"]';
  const fill = css.split(selector + ' {')[1]?.split('}')[0];
  const overlay = css.split(selector + '::after {')[1]?.split('}')[0] ?? '';
  expect(fill).toContain('isolation: isolate;');
  expect(overlay).toContain('z-index: -1;');
  expect(overlay).toContain(
    '--ui-color-interactive-hover: var(--ui-color-shadow-inner);'
  );
  expect(overlay).toContain(
    '--ui-color-interactive-press: var(--ui-color-shadow-soft);'
  );
  for (const colors of Object.values(COLOR_PALETTES)) {
    for (const stop of [colors.primaryFace, colors.primaryDeep]) {
      const hover = primaryContrast(colors.onPrimary, colors.shadowInner, stop);
      const press = primaryContrast(colors.onPrimary, colors.shadowSoft, stop);
      expect(hover).toBeGreaterThanOrEqual(4.5);
      expect(press).toBeGreaterThan(hover);
    }
  }
});

function fieldContrast(ink: string, surface: string): number {
  const foreground = parseColor(ink);
  const background = parseColor(surface);
  if (!foreground || !background) throw new Error('Invalid field colors');
  return contrastRatio(foreground, background);
}

test('field edges and focus remain distinct against each supported neutral surface', async () => {
  const hosts = await read('src/hosts.css');
  const input = hosts.split('  .input {')[1]?.split('}')[0];
  expect(input).toContain(
    'border: var(--ui-ring-hairline) solid var(--ui-color-outline);'
  );
  for (const colors of Object.values(COLOR_PALETTES)) {
    for (const surface of [
      colors.background,
      colors.surface,
      colors.surfaceMuted,
      colors.surfaceElevated,
      colors.surfaceOverlay,
    ]) {
      for (const [ink, minimum] of [
        [colors.outline, 3],
        [colors.focusRing, 3],
        [colors.text, 4.5],
        [colors.textSecondary, 4.5],
        [colors.destructive, 4.5],
      ] as const) {
        expect(
          fieldContrast(ink, surface),
          `${ink} on ${surface}`
        ).toBeGreaterThanOrEqual(minimum);
      }
    }
  }
});
